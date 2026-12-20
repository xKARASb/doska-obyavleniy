import sharp from "sharp";
import { mkdir } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { check, type DB, Failure } from "./db";
import { audit } from "./posts";
export const dir = process.env.MEDIA_DIR || ".local/media";
export type Queryable = {
  query(
    text: string,
    values?: unknown[],
  ): Promise<{ rows: Record<string, unknown>[]; rowCount: number | null }>;
};
export type SaveImageOptions = {
  owner?: string | null;
  source?: string | null;
  license?: string | null;
  title?: string;
  category?: string;
};
export type SavedAsset = {
  id: string;
  path: string;
  title: string;
  sticker: boolean;
  owner: string | null;
  source: string | null;
  license: string | null;
  category: string;
};
async function writeImage(data: Buffer) {
  const id = randomUUID();
  await mkdir(dir, { recursive: true });
  try {
    const image = sharp(data, { limitInputPixels: 24000000, failOn: "error" });
    const { format, width, height, pages } = await image.metadata();
    check(
      ["jpeg", "png", "gif", "webp"].includes(format) &&
        width <= 8192 &&
        height <= 8192 &&
        (pages || 1) <= 100,
      "Нужен JPEG, PNG, GIF или WebP до 24 Мп",
      415,
    );
    for (const size of [600, 1920])
      await image
        .clone()
        .rotate()
        .resize(size, size, { fit: "inside", withoutEnlargement: true })
        .webp({ quality: 87 })
        .toFile(dir + "/" + id + "-" + size + ".webp");
  } catch {
    throw new Failure(
      "Проверьте изображение. Нужен JPEG, PNG, GIF или WebP до 24 Мп.",
      415,
    );
  }
  return id;
}
export async function saveImage(
  db: Queryable,
  buffer: Buffer,
  {
    owner,
    source = null,
    license = null,
    title = "Моё фото",
    category = "Загрузки",
  }: SaveImageOptions = {},
) {
  const id = await writeImage(buffer);
  const path = "/media/" + id;
  const resolvedOwner =
    owner !== undefined
      ? owner
      : (((await db.query("select actor() as id")).rows[0]?.id as
          | string
          | null
          | undefined) ?? null);
  return (
    await db.query(
      "insert into assets(id,path,title,category,owner,source,license) values($1,$2,$3,$4,$5,$6,$7) returning id,path,title,sticker,owner,source,license,category",
      [id, path, title, category, resolvedOwner, source, license],
    )
  ).rows[0] as SavedAsset;
}
export async function upload(db: DB, req: Request) {
  const limit =
    (await db.query("select max_mb from settings")).rows[0].max_mb * 1048576;
  check(
    Number(req.headers.get("content-length")) > 0 &&
      Number(req.headers.get("content-length")) <= limit,
    "Проверьте размер файла",
    413,
  );
  const replace = new URL(req.url).searchParams.get("replace");
  if (replace)
    check(
      (
        await db.query(
          "select 1 from assets where id=$1 and owner is null and level()='admin'",
          [replace],
        )
      ).rowCount,
    );
  const data = Buffer.from(await req.arrayBuffer());
  check(data.length <= limit, "Слишком большой файл", 413);
  if (replace) {
    const id = await writeImage(data);
    const path = "/media/" + id;
    check(
      (
        await db.query(
          "update assets set path=$1 where id=$2 and owner is null and level()='admin'",
          [path, replace],
        )
      ).rowCount,
    );
    await audit(db, "replace", replace);
    return {};
  }
  const asset = await saveImage(db, data);
  return {
    asset: {
      id: asset.id,
      path: asset.path,
      title: asset.title,
      sticker: asset.sticker,
    },
  };
}
