import { randomUUID } from "node:crypto";
import { fileName, original, templates, type Theme } from "../../model";
import type { Queryable } from "../media";
import type { NormalizedPost } from "./types";

export type { Queryable };

export type SourceKind = "vk" | "tg";

export type SourceRow = {
  id: string;
  kind: SourceKind;
  external_id: string;
  title: string;
  enabled: boolean;
  cursor: string | null;
  last_error: string | null;
  created: Date;
  updated: Date;
};

/** Store input. Compatible with NormalizedPost; `raw` is optional and defaults to the post. */
export type IngestPostInput = Omit<
  NormalizedPost,
  "publishedAt" | "filename" | "template" | "category" | "photoUrls"
> & {
  publishedAt: Date | string;
  filename?: string;
  template: Theme | string;
  category?: string;
  raw?: unknown;
};

export type StoreIngestedResult = {
  status: "created" | "duplicate";
  announcementId?: string;
};

const filenameOk = /^[А-Яа-яЁёa-zA-Z0-9+.!_ ()—-]{0,56}$/;
const accentMax = 28;
const defaultDesign = {
  palette: "auto",
  size: "auto",
  position: "auto",
  accent: "",
};

function ingestPrice(price: IngestPostInput["price"]): number | null {
  if (price == null) return null;
  if (typeof price !== "number" || !Number.isFinite(price) || price < 0)
    return null;
  return Math.round(price * 100) / 100;
}

function ingestDesign(accent: IngestPostInput["accent"]) {
  return {
    ...defaultDesign,
    accent: (accent ?? "").trim().slice(0, accentMax),
  };
}

export function clipIngestFields(post: IngestPostInput) {
  const title = post.title.trim().slice(0, 100);
  const description = post.description.slice(0, 4000);
  const tags = post.tags.slice(0, 180);
  const given = post.filename?.trim() ?? "";
  const filename =
    given && filenameOk.test(given) ? given : fileName(title || "NEW_OFFER");
  const template = (
    post.template in templates ? post.template : "txt"
  ) as Theme;
  const price = ingestPrice(post.price);
  const design = ingestDesign(post.accent);
  return { title, description, tags, filename, template, price, design };
}

async function withTx<T>(db: Queryable, work: () => Promise<T>): Promise<T> {
  await db.query("begin");
  try {
    const result = await work();
    await db.query("commit");
    return result;
  } catch (error) {
    await db.query("rollback");
    throw error;
  }
}

async function resolveCategory(db: Queryable, requested?: string) {
  if (requested) {
    const hit = await db.query(
      "select slug from categories where slug=$1 and active",
      [requested],
    );
    if (hit.rowCount) return requested;
  }
  const news = await db.query(
    "select 1 from categories where slug='news' and active",
  );
  return news.rowCount ? "news" : "other";
}

async function attachImages(
  db: Queryable,
  postId: string,
  imageAssetIds: string[] | undefined,
) {
  if (!imageAssetIds?.length) return;
  const found = await db.query(
    "select id, sticker from assets where id = any($1::text[]) and active",
    [imageAssetIds],
  );
  const byId = new Map(
    found.rows.map((row) => [String(row.id), Boolean(row.sticker)]),
  );
  let photos = 0;
  let stickers = 0;
  let position = 0;
  for (const id of imageAssetIds) {
    if (position > 6) break;
    const sticker = byId.get(id);
    if (sticker === undefined) continue;
    if (sticker) {
      if (stickers >= 3) continue;
      stickers += 1;
    } else {
      if (photos >= 4) continue;
      photos += 1;
    }
    await db.query(
      "insert into images(post,asset,position,crop) values($1,$2,$3,$4)",
      [postId, id, position, original],
    );
    position += 1;
  }
}

export async function ensureSource(
  db: Queryable,
  {
    kind,
    externalId,
    title,
  }: { kind: SourceKind; externalId: string; title: string },
): Promise<SourceRow> {
  const row = (
    await db.query(
      `insert into sources(kind, external_id, title) values($1,$2,$3)
       on conflict (kind, external_id) do update
         set title=excluded.title, updated=now()
       returning id, kind, external_id, title, enabled, cursor, last_error, created, updated`,
      [kind, externalId, title],
    )
  ).rows[0];
  return row as SourceRow;
}

export async function updateSourceCursor(
  db: Queryable,
  sourceId: string,
  cursor: string | null,
) {
  await db.query(
    "update sources set cursor=$2, last_error=null, updated=now() where id=$1",
    [sourceId, cursor],
  );
}

export async function setSourceError(
  db: Queryable,
  sourceId: string,
  error: string | null,
) {
  await db.query(
    "update sources set last_error=$2, updated=now() where id=$1",
    [sourceId, error],
  );
}

export async function storeIngestedPost(
  db: Queryable,
  {
    sourceId,
    authorId,
    post,
    imageAssetIds,
  }: {
    sourceId: string;
    authorId: string;
    post: IngestPostInput;
    imageAssetIds?: string[];
  },
): Promise<StoreIngestedResult> {
  return withTx(db, async () => {
    const claimed = await db.query(
      `insert into ingested(source_id, external_post_id, raw)
       values($1,$2,$3::jsonb)
       on conflict (source_id, external_post_id) do nothing
       returning source_id`,
      [sourceId, post.externalId, JSON.stringify(post.raw ?? post)],
    );
    if (!claimed.rowCount) {
      const existing = await db.query(
        "select announcement_id from ingested where source_id=$1 and external_post_id=$2",
        [sourceId, post.externalId],
      );
      const announcementId = existing.rows[0]?.announcement_id as
        string | null | undefined;
      return announcementId
        ? { status: "duplicate", announcementId }
        : { status: "duplicate" };
    }
    const fields = clipIngestFields(post);
    const category = await resolveCategory(db, post.category);
    const id = randomUUID();
    const contact = post.sourceUrl.slice(0, 200);
    const publishedAt = new Date(post.publishedAt);
    const created = Number.isNaN(publishedAt.getTime())
      ? new Date()
      : publishedAt;
    await db.query(
      `insert into announcements(
         id, author, category, title, filename, description, tags,
         price, currency, anonymous, contact, template, design_config,
         status, source_url, created)
       values($1,$2,$3,$4,$5,$6,$7,$8,'₽',false,$9,$10,$11,'pending_review',$12,$13)`,
      [
        id,
        authorId,
        category,
        fields.title,
        fields.filename,
        fields.description,
        fields.tags,
        fields.price,
        contact,
        fields.template,
        fields.design,
        post.sourceUrl,
        created,
      ],
    );
    await attachImages(db, id, imageAssetIds);
    await db.query(
      "update ingested set announcement_id=$3 where source_id=$1 and external_post_id=$2",
      [sourceId, post.externalId, id],
    );
    return { status: "created", announcementId: id };
  });
}
