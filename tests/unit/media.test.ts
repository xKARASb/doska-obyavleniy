import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import sharp from "sharp";
import type { Queryable, SavedAsset } from "../../src/server/media";

const fixture = await readFile(
  new URL("./fixtures/tiny.png", import.meta.url),
);

let mediaDir: string;
let saveImage: typeof import("../../src/server/media").saveImage;
let Failure: typeof import("../../src/server/db").Failure;

function mockDb(actor: string | null = null) {
  const calls: { sql: string; params?: unknown[] }[] = [];
  const db: Queryable = {
    async query(sql: string, params?: unknown[]) {
      calls.push({ sql, params });
      if (sql.includes("actor()"))
        return { rows: [{ id: actor }], rowCount: 1 };
      if (sql.includes("insert into assets")) {
        const row: SavedAsset = {
          id: String(params?.[0]),
          path: String(params?.[1]),
          title: String(params?.[2]),
          category: String(params?.[3]),
          owner: (params?.[4] as string | null) ?? null,
          source: (params?.[5] as string | null) ?? null,
          license: (params?.[6] as string | null) ?? null,
          sticker: false,
        };
        return { rows: [row], rowCount: 1 };
      }
      throw new Error("unexpected query: " + sql);
    },
  };
  return { db, calls };
}

beforeAll(async () => {
  mediaDir = await mkdtemp(join(tmpdir(), "fvt-media-"));
  process.env.MEDIA_DIR = mediaDir;
  ({ saveImage } = await import("../../src/server/media"));
  ({ Failure } = await import("../../src/server/db"));
});

afterAll(async () => {
  await rm(mediaDir, { recursive: true, force: true });
});

describe("saveImage", () => {
  it("пишет WebP и строку assets без сессии", async () => {
    const { db, calls } = mockDb();
    const asset = await saveImage(db, fixture, {
      owner: null,
      source: "https://example.invalid/post",
      license: "цитата",
      title: "Новость",
    });
    expect(asset.owner).toBeNull();
    expect(asset.source).toBe("https://example.invalid/post");
    expect(asset.license).toBe("цитата");
    expect(asset.title).toBe("Новость");
    expect(asset.category).toBe("Загрузки");
    expect(asset.path).toBe("/media/" + asset.id);
    expect(asset.sticker).toBe(false);
    expect(calls.some((c) => c.sql.includes("actor()"))).toBe(false);
    expect(calls.find((c) => c.sql.includes("insert into assets"))?.params).toEqual(
      [
        asset.id,
        asset.path,
        "Новость",
        "Загрузки",
        null,
        "https://example.invalid/post",
        "цитата",
      ],
    );
    for (const size of [600, 1920]) {
      const file = await readFile(join(mediaDir, asset.id + "-" + size + ".webp"));
      const meta = await sharp(file).metadata();
      expect(meta.format).toBe("webp");
      expect(meta.width).toBe(8);
      expect(meta.height).toBe(8);
    }
  });
  it("по умолчанию берёт владельца из actor()", async () => {
    const uid = "20060000-0000-4000-8000-000000000099";
    const { db, calls } = mockDb(uid);
    const asset = await saveImage(db, fixture);
    expect(asset.owner).toBe(uid);
    expect(asset.title).toBe("Моё фото");
    expect(asset.category).toBe("Загрузки");
    expect(calls.some((c) => c.sql.includes("actor()"))).toBe(true);
  });
  it("отклоняет не изображение", async () => {
    const { db } = mockDb();
    await expect(saveImage(db, Buffer.from("not-an-image"))).rejects.toMatchObject(
      {
        message:
          "Проверьте изображение. Нужен JPEG, PNG, GIF или WebP до 24 Мп.",
        status: 415,
      },
    );
    await expect(
      saveImage(db, Buffer.from("not-an-image")),
    ).rejects.toBeInstanceOf(Failure);
  });
});
