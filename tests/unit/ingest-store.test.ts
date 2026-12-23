import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { existsSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { fileName, templates, type Theme } from "../../src/model";
import {
  clipIngestFields,
  ensureSource,
  setSourceError,
  storeIngestedPost,
  updateSourceCursor,
  type IngestPostInput,
} from "../../src/server/ingest/store";
import {
  ensureIngestAuthor,
  INGEST_AUTHOR_ID,
} from "../../scripts/ingest-author";
import type { NormalizedPost } from "../../src/server/ingest/types";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");
const url = process.env.OWNER_URL;

const sample = (over: Partial<IngestPostInput> = {}): IngestPostInput => ({
  externalId: "post-1",
  sourceUrl: "https://example.invalid/wall-1_1",
  publishedAt: new Date("2026-12-01T12:00:00Z"),
  title: "Заголовок новости",
  description: "Текст поста",
  tags: "фвт новости",
  template: "txt",
  raw: { id: 1, text: "Текст поста" },
  ...over,
});

type _NormalizedFitsStore = NormalizedPost extends IngestPostInput
  ? true
  : never;
const _normalizedFitsStore: _NormalizedFitsStore = true;
void _normalizedFitsStore;

type _TemplateIsTheme = NormalizedPost["template"] extends Theme
  ? Theme extends NormalizedPost["template"]
    ? true
    : never
  : never;
const _templateIsTheme: _TemplateIsTheme = true;
void _templateIsTheme;

describe("clipIngestFields", () => {
  it("обрезает title, description и tags по лимитам объявления", () => {
    const clipped = clipIngestFields(
      sample({
        title: "я".repeat(120),
        description: "д".repeat(4100),
        tags: "т".repeat(200),
      }),
    );
    expect(clipped.title).toHaveLength(100);
    expect(clipped.description).toHaveLength(4000);
    expect(clipped.tags).toHaveLength(180);
  });
  it("собирает filename из заголовка и отбрасывает неизвестный шаблон", () => {
    const clipped = clipIngestFields(
      sample({ title: "Новость дня", filename: "bad/name", template: "html" }),
    );
    expect(clipped.filename).toBe(fileName("Новость дня"));
    expect(clipped.template).toBe("txt");
  });
  it("оставляет корректный filename", () => {
    expect(
      clipIngestFields(sample({ filename: "NEWS_FVT.EXE" })).filename,
    ).toBe("NEWS_FVT.EXE");
  });
  it("принимает любой ключ templates и отбрасывает неизвестный", () => {
    for (const template of Object.keys(templates) as Theme[]) {
      expect(clipIngestFields(sample({ template })).template).toBe(template);
    }
    expect(clipIngestFields(sample({ template: "html" })).template).toBe("txt");
  });
  it("пропускает цену и обрезает accent до лимита оформления", () => {
    const clipped = clipIngestFields(
      sample({
        price: 1500.5,
        accent: "  И это далеко не всё, ещё длиннее лимита  ",
      }),
    );
    expect(clipped.price).toBe(1500.5);
    expect(clipped.design.accent).toHaveLength(28);
    expect(clipIngestFields(sample({ price: null })).price).toBeNull();
    expect(clipIngestFields(sample()).price).toBeNull();
    expect(clipIngestFields(sample()).design.accent).toBe("");
  });
});

describe.skipIf(!url)("ingest store", () => {
  const c = new Client({ connectionString: url });
  const createdSources: string[] = [];
  const createdPosts: string[] = [];
  let reviewWas = true;

  beforeAll(async () => {
    await c.connect();
    await ensureIngestAuthor(c);
    await c.query(
      "insert into templates(slug,name) values('txt','Блокнот'),('photo','Фотография'),('lots','Четыре лота') on conflict do nothing",
    );
    await c.query(
      "insert into categories(slug,name) values('other','Разное') on conflict do nothing",
    );
    await c.query(
      `insert into assets(id,path,title,category,sticker) values
        ('g0','/art/g0.webp','ЭЛТ','Компьютеры',false),
        ('s0','/art/s0.svg','СРОЧНО!','Наклейки',true)
       on conflict do nothing`,
    );
    reviewWas = (await c.query("select review from settings")).rows[0].review;
  });
  afterAll(async () => {
    await c.query("update settings set review=$1", [reviewWas]);
    if (createdPosts.length)
      await c.query("delete from announcements where id = any($1::uuid[])", [
        createdPosts,
      ]);
    if (createdSources.length)
      await c.query("delete from sources where id = any($1::uuid[])", [
        createdSources,
      ]);
    await c.end();
  });

  async function source(kind: "vk" | "tg" = "vk") {
    const row = await ensureSource(c, {
      kind,
      externalId: "test-" + randomUUID(),
      title: "Тестовый источник",
    });
    createdSources.push(row.id);
    return row;
  }

  it("создаёт источник и повторно возвращает ту же строку", async () => {
    const first = await ensureSource(c, {
      kind: "vk",
      externalId: "club-ensure-" + randomUUID(),
      title: "Паблик",
    });
    createdSources.push(first.id);
    const second = await ensureSource(c, {
      kind: "vk",
      externalId: first.external_id,
      title: "Паблик обновлён",
    });
    expect(second.id).toBe(first.id);
    expect(second.title).toBe("Паблик обновлён");
    expect(second.kind).toBe("vk");
    expect(second.enabled).toBe(true);
  });

  it("пишет курсор и ошибку источника", async () => {
    const row = await source("tg");
    await updateSourceCursor(c, row.id, "42");
    await setSourceError(c, row.id, "timeout");
    const stored = (
      await c.query("select cursor, last_error from sources where id=$1", [
        row.id,
      ])
    ).rows[0];
    expect(stored).toEqual({ cursor: "42", last_error: "timeout" });
    await updateSourceCursor(c, row.id, "43");
    const cleared = (
      await c.query("select cursor, last_error from sources where id=$1", [
        row.id,
      ])
    ).rows[0];
    expect(cleared).toEqual({ cursor: "43", last_error: null });
  });

  it("создаёт pending_review даже при settings.review=false и дедупит повтор", async () => {
    await c.query("update settings set review=false");
    try {
      const src = await source();
      const post = sample({
        externalId: "dedup-1",
        title: "я".repeat(120),
        description: "д".repeat(4100),
        tags: "т".repeat(200),
      });
      const first = await storeIngestedPost(c, {
        sourceId: src.id,
        authorId: INGEST_AUTHOR_ID,
        post,
        imageAssetIds: ["g0", "s0"],
      });
      expect(first.status).toBe("created");
      expect(first.announcementId).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
      );
      createdPosts.push(first.announcementId!);
      const ad = (
        await c.query(
          "select status, category, title, description, tags, filename, template, source_url, contact, author, price, design_config from announcements where id=$1",
          [first.announcementId],
        )
      ).rows[0];
      expect(ad.status).toBe("pending_review");
      expect(ad.category).toBe("news");
      expect(ad.title).toHaveLength(100);
      expect(ad.description).toHaveLength(4000);
      expect(ad.tags).toHaveLength(180);
      expect(ad.filename).toBe(fileName(ad.title));
      expect(ad.template).toBe("txt");
      expect(ad.source_url).toBe(post.sourceUrl);
      expect(ad.contact).toBe(post.sourceUrl);
      expect(ad.author).toBe(INGEST_AUTHOR_ID);
      expect(ad.price).toBeNull();
      expect(ad.design_config.accent).toBe("");
      const pics = (
        await c.query(
          "select asset, position from images where post=$1 order by position",
          [first.announcementId],
        )
      ).rows;
      expect(pics).toEqual([
        { asset: "g0", position: 0 },
        { asset: "s0", position: 1 },
      ]);
      const ingested = (
        await c.query(
          "select announcement_id, raw from ingested where source_id=$1 and external_post_id=$2",
          [src.id, post.externalId],
        )
      ).rows[0];
      expect(ingested.announcement_id).toBe(first.announcementId);
      expect(ingested.raw).toEqual(post.raw);
      const second = await storeIngestedPost(c, {
        sourceId: src.id,
        authorId: INGEST_AUTHOR_ID,
        post: sample({ externalId: "dedup-1", title: "Другой заголовок" }),
      });
      expect(second).toEqual({
        status: "duplicate",
        announcementId: first.announcementId,
      });
      const count = (
        await c.query(
          "select count(*)::int as n from announcements where author=$1 and source_url=$2",
          [INGEST_AUTHOR_ID, post.sourceUrl],
        )
      ).rows[0].n;
      expect(count).toBe(1);
    } finally {
      await c.query("update settings set review=$1", [reviewWas]);
    }
  });

  it("принимает NormalizedPost без raw и кладёт в news", async () => {
    const src = await source();
    const normalized: NormalizedPost = {
      externalId: "news-1",
      sourceUrl: "https://vk.com/wall-1_1",
      publishedAt: new Date("2026-12-01T12:00:00Z"),
      title: "Новость",
      description: "Текст",
      tags: "ФВТ",
      filename: "NEWS.EXE",
      template: "photo",
      category: "news",
      photoUrls: ["https://example.invalid/p.jpg"],
    };
    const created = await storeIngestedPost(c, {
      sourceId: src.id,
      authorId: INGEST_AUTHOR_ID,
      post: normalized,
    });
    createdPosts.push(created.announcementId!);
    const ad = (
      await c.query(
        "select category, template, status from announcements where id=$1",
        [created.announcementId],
      )
    ).rows[0];
    expect(ad).toEqual({
      category: "news",
      template: "photo",
      status: "pending_review",
    });
    const ingested = (
      await c.query(
        "select raw from ingested where source_id=$1 and external_post_id=$2",
        [src.id, normalized.externalId],
      )
    ).rows[0];
    expect(ingested.raw.externalId).toBe("news-1");
  });

  it("пишет price и design_config.accent, если они заданы", async () => {
    const src = await source();
    const created = await storeIngestedPost(c, {
      sourceId: src.id,
      authorId: INGEST_AUTHOR_ID,
      post: sample({
        externalId: "price-accent-1",
        template: "lots",
        price: 2500,
        accent: "Четыре лота",
        lines: ["Стол — дуб", "Стул — бук"],
      }),
    });
    createdPosts.push(created.announcementId!);
    const ad = (
      await c.query(
        "select template, price, design_config, description from announcements where id=$1",
        [created.announcementId],
      )
    ).rows[0];
    expect(ad.template).toBe("lots");
    expect(Number(ad.price)).toBe(2500);
    expect(ad.design_config).toMatchObject({
      palette: "auto",
      size: "auto",
      position: "auto",
      accent: "Четыре лота",
    });
    expect(ad.description).toBe("Текст поста");
  });

  it("падает на other, если категории news нет", async () => {
    const src = await source();
    await c.query("update categories set active=false where slug='news'");
    try {
      const created = await storeIngestedPost(c, {
        sourceId: src.id,
        authorId: INGEST_AUTHOR_ID,
        post: sample({ externalId: "fallback-other" }),
      });
      createdPosts.push(created.announcementId!);
      const ad = (
        await c.query("select category from announcements where id=$1", [
          created.announcementId,
        ])
      ).rows[0];
      expect(ad.category).toBe("other");
    } finally {
      await c.query("update categories set active=true where slug='news'");
    }
  });
});
