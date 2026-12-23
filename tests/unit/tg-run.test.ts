import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Client } from "pg";
import type { Queryable } from "../../src/server/media";
import type { ImageProvider } from "../../src/server/images/provider";
import type { TgConfig } from "../../src/server/ingest/config";
import type { TgChannelMessage } from "../../src/server/ingest/tg/client";
import {
  channelUsername,
  floodWaitSeconds,
  runTgIngest,
  type TgIngestClient,
} from "../../src/server/ingest/tg/run";
import {
  ensureIngestAuthor,
  INGEST_AUTHOR_ID,
} from "../../scripts/ingest-author";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");
const url = process.env.OWNER_URL;
const fixture = await readFile(new URL("./fixtures/tiny.png", import.meta.url));
const LIBRARY = [
  {
    id: "g32",
    title: "Учебники",
    tags: "Учебники Учёба",
    category: "Учёба",
  },
  {
    id: "g0",
    title: "Монитор",
    tags: "Монитор Компьютеры",
    category: "Компьютеры",
  },
];
const failingProvider: ImageProvider = {
  name: "boom",
  async generate() {
    throw new Error("provider exploded");
  },
};

const config = (channels: string[]): TgConfig => ({
  apiId: 1,
  apiHash: "hash",
  session: "session",
  channels,
});

const msg = (
  over: Partial<TgChannelMessage> & Pick<TgChannelMessage, "id">,
): TgChannelMessage => ({
  date: new Date("2026-12-01T12:00:00Z"),
  text: "",
  hasPhoto: false,
  groupedId: null,
  ...over,
});

type FakeState = {
  connected: number;
  disconnected: number;
  history: { username: string; minId?: number; limit?: number }[];
  downloads: number[];
};

function fakeClient({
  byChannel,
  photos = true,
  historyError,
  connectError,
  floodOnce,
}: {
  byChannel: Record<string, TgChannelMessage[]>;
  photos?: boolean;
  historyError?: Record<string, unknown>;
  connectError?: unknown;
  floodOnce?: { channel: string; error: unknown };
}): TgIngestClient & { state: FakeState } {
  const state: FakeState = {
    connected: 0,
    disconnected: 0,
    history: [],
    downloads: [],
  };
  let flooded = false;
  return {
    state,
    async connect() {
      state.connected += 1;
      if (connectError) throw connectError;
    },
    async disconnect() {
      state.disconnected += 1;
    },
    async getChannelHistory(username, options = {}) {
      state.history.push({
        username,
        minId: options.minId,
        limit: options.limit,
      });
      if (floodOnce && floodOnce.channel === username && !flooded) {
        flooded = true;
        throw floodOnce.error;
      }
      const err = historyError?.[username];
      if (err) throw err;
      const all = byChannel[username] ?? [];
      const minId = options.minId;
      const filtered =
        minId === undefined ? all : all.filter((item) => item.id > minId);
      const limit = options.limit ?? filtered.length;
      return filtered.slice(0, limit);
    },
    async downloadPhoto(message) {
      state.downloads.push(message.id);
      if (!photos) throw Error("no photo");
      return Buffer.from(fixture);
    },
  };
}

function memoryDb() {
  const sources = new Map<
    string,
    {
      id: string;
      kind: string;
      external_id: string;
      title: string;
      enabled: boolean;
      cursor: string | null;
      last_error: string | null;
      created: Date;
      updated: Date;
    }
  >();
  const ingested = new Map<string, { announcement_id: string | null }>();
  const writes: string[] = [];
  const db: Queryable = {
    async query(sql: string, params: unknown[] = []) {
      const text = sql.replace(/\s+/g, " ").trim();
      if (/^(begin|commit|rollback)$/i.test(text))
        return { rows: [], rowCount: 0 };
      writes.push(text);
      if (text.startsWith("insert into sources")) {
        const kind = String(params[0]);
        const externalId = String(params[1]);
        const title = String(params[2]);
        const key = `${kind}:${externalId}`;
        const existing = sources.get(key);
        const row = existing ?? {
          id: randomUUID(),
          kind,
          external_id: externalId,
          title,
          enabled: true,
          cursor: null,
          last_error: null,
          created: new Date(),
          updated: new Date(),
        };
        row.title = title;
        sources.set(key, row);
        return { rows: [row], rowCount: 1 };
      }
      if (text.startsWith("select cursor from sources")) {
        const row = sources.get(`tg:${params[0]}`);
        return {
          rows: row ? [{ cursor: row.cursor }] : [],
          rowCount: row ? 1 : 0,
        };
      }
      if (text.startsWith("update sources set cursor=")) {
        for (const row of sources.values()) {
          if (row.id === params[0]) {
            row.cursor = (params[1] as string | null) ?? null;
            row.last_error = null;
          }
        }
        return { rows: [], rowCount: 1 };
      }
      if (text.startsWith("update sources set last_error=")) {
        for (const row of sources.values()) {
          if (row.id === params[0])
            row.last_error = (params[1] as string | null) ?? null;
        }
        return { rows: [], rowCount: 1 };
      }
      if (text.includes("from ingested i") && text.includes("join sources")) {
        const source = sources.get(`tg:${params[0]}`);
        const hit = source && ingested.has(`${source.id}:${params[1]}`) ? 1 : 0;
        return { rows: hit ? [{}] : [], rowCount: hit };
      }
      if (text.startsWith("insert into ingested")) {
        const key = `${params[0]}:${params[1]}`;
        if (ingested.has(key)) return { rows: [], rowCount: 0 };
        ingested.set(key, { announcement_id: null });
        return { rows: [{ source_id: params[0] }], rowCount: 1 };
      }
      if (text.startsWith("select announcement_id from ingested")) {
        const row = ingested.get(`${params[0]}:${params[1]}`);
        return {
          rows: row ? [{ announcement_id: row.announcement_id }] : [],
          rowCount: row ? 1 : 0,
        };
      }
      if (text.includes("from categories where slug=$1"))
        return { rows: [{ slug: params[0] }], rowCount: 1 };
      if (text.includes("from categories where slug='news'"))
        return { rows: [{}], rowCount: 1 };
      if (text.startsWith("insert into announcements"))
        return { rows: [], rowCount: 1 };
      if (text.includes("from assets") && text.includes("^g[0-9]+$"))
        return { rows: LIBRARY, rowCount: LIBRARY.length };
      if (text.includes("sticker and active")) return { rows: [], rowCount: 0 };
      if (text.startsWith("select id, sticker from assets")) {
        const ids = (params[0] as string[]) ?? [];
        const rows = ids.map((id) => ({
          id,
          sticker: String(id).startsWith("s"),
        }));
        return { rows, rowCount: rows.length };
      }
      if (text.startsWith("insert into images"))
        return { rows: [], rowCount: 1 };
      if (text.startsWith("update ingested set announcement_id=")) {
        const row = ingested.get(`${params[0]}:${params[1]}`);
        if (row) row.announcement_id = String(params[2]);
        return { rows: [], rowCount: 1 };
      }
      if (text.includes("max_mb"))
        return { rows: [{ max_mb: 6 }], rowCount: 1 };
      if (text.startsWith("insert into assets")) {
        return {
          rows: [
            {
              id: String(params[0]),
              path: String(params[1]),
              title: String(params[2]),
              category: String(params[3]),
              owner: null,
              source: params[5] ?? null,
              license: params[6] ?? null,
              sticker: false,
            },
          ],
          rowCount: 1,
        };
      }
      throw new Error("unexpected query: " + text);
    },
  };
  return { db, sources, ingested, writes };
}

describe("tg ingest helpers", () => {
  it("нормализует username канала", () => {
    expect(channelUsername("@fvt_news")).toBe("fvt_news");
    expect(channelUsername("https://t.me/s/fvt_news")).toBe("fvt_news");
  });
  it("читает секунды FLOOD_WAIT из разных форм ошибки", () => {
    expect(floodWaitSeconds({ seconds: 12 })).toBe(12);
    expect(floodWaitSeconds(new Error("FLOOD_WAIT_30"))).toBe(30);
    expect(floodWaitSeconds(new Error("A wait of 9 seconds is required"))).toBe(
      9,
    );
    expect(floodWaitSeconds(new Error("timeout"))).toBeUndefined();
  });
});

describe("runTgIngest", () => {
  let mediaDir: string;
  beforeAll(async () => {
    mediaDir = await mkdtemp(join(tmpdir(), "fvt-tg-run-"));
    process.env.MEDIA_DIR = mediaDir;
  });
  afterAll(async () => {
    await rm(mediaDir, { recursive: true, force: true });
  });

  it("создаёт посты, качает фото, обновляет курсор и отключается", async () => {
    const { db, sources } = memoryDb();
    const client = fakeClient({
      byChannel: {
        fvt_news: [
          msg({ id: 10, text: "Первая новость факультета" }),
          msg({
            id: 11,
            text: "Снимок с хакатона",
            hasPhoto: true,
          }),
          msg({ id: 12, text: "   " }),
        ],
      },
    });
    const summary = await runTgIngest(db, {
      config: config(["@fvt_news"]),
      authorId: INGEST_AUTHOR_ID,
      client,
      log: () => {},
    });
    expect(summary.perSource).toEqual([
      {
        channel: "fvt_news",
        fetched: 3,
        created: 2,
        duplicate: 0,
        skipped: 1,
        generated: 0,
        library: 1,
      },
    ]);
    expect(client.state.connected).toBe(1);
    expect(client.state.disconnected).toBe(1);
    expect(client.state.downloads).toEqual([11]);
    expect(client.state.history[0]).toMatchObject({ username: "fvt_news" });
    expect(sources.get("tg:fvt_news")?.cursor).toBe("12");
    expect(sources.get("tg:fvt_news")?.last_error).toBeNull();
  });

  it("повторный прогон считает дубликаты и передаёт minId курсора", async () => {
    const { db } = memoryDb();
    const client = fakeClient({
      byChannel: {
        fvt_news: [msg({ id: 10, text: "Первая новость факультета" })],
      },
    });
    await runTgIngest(db, {
      config: config(["fvt_news"]),
      authorId: INGEST_AUTHOR_ID,
      client,
      log: () => {},
    });
    const second = fakeClient({
      byChannel: {
        fvt_news: [
          msg({ id: 10, text: "Первая новость факультета" }),
          msg({ id: 13, text: "Вторая новость факультета" }),
        ],
      },
    });
    const summary = await runTgIngest(db, {
      config: config(["fvt_news"]),
      authorId: INGEST_AUTHOR_ID,
      client: second,
      log: () => {},
    });
    expect(second.state.history[0]?.minId).toBe(10);
    expect(summary.perSource[0]).toMatchObject({
      fetched: 1,
      created: 1,
      duplicate: 0,
    });
  });

  it("склеивает альбом и качает все фото группы", async () => {
    const { db } = memoryDb();
    const client = fakeClient({
      byChannel: {
        fvt_news: [
          msg({
            id: 50,
            hasPhoto: true,
            groupedId: "album-1",
          }),
          msg({
            id: 51,
            text: "Фотоотчёт с дня открытых дверей.",
            hasPhoto: true,
            groupedId: "album-1",
          }),
        ],
      },
    });
    const summary = await runTgIngest(db, {
      config: config(["fvt_news"]),
      authorId: INGEST_AUTHOR_ID,
      client,
      log: () => {},
    });
    expect(summary.perSource[0]).toMatchObject({
      fetched: 2,
      created: 1,
      skipped: 0,
    });
    expect(client.state.downloads).toEqual([50, 51]);
  });

  it("dryRun не пишет в БД и не качает фото", async () => {
    const { db, writes, sources } = memoryDb();
    const client = fakeClient({
      byChannel: {
        fvt_news: [
          msg({ id: 10, text: "Первая новость факультета" }),
          msg({ id: 11, text: "Фото", hasPhoto: true }),
        ],
      },
    });
    const summary = await runTgIngest(db, {
      config: config(["fvt_news"]),
      authorId: INGEST_AUTHOR_ID,
      client,
      dryRun: true,
      log: () => {},
    });
    expect(summary.perSource[0]).toMatchObject({
      fetched: 2,
      created: 2,
      skipped: 0,
    });
    expect(client.state.downloads).toEqual([]);
    expect(sources.size).toBe(0);
    expect(writes.every((sql) => sql.toLowerCase().startsWith("select"))).toBe(
      true,
    );
  });

  it("ошибка канала пишется в last_error и не рвёт остальные", async () => {
    const { db, sources } = memoryDb();
    const client = fakeClient({
      byChannel: {
        ok_news: [msg({ id: 3, text: "Живой канал" })],
      },
      historyError: { bad_news: new Error("CHANNEL_PRIVATE") },
    });
    const summary = await runTgIngest(db, {
      config: config(["bad_news", "ok_news"]),
      authorId: INGEST_AUTHOR_ID,
      client,
      log: () => {},
    });
    expect(summary.perSource[0]).toMatchObject({
      channel: "bad_news",
      error: "CHANNEL_PRIVATE",
    });
    expect(summary.perSource[1]).toMatchObject({
      channel: "ok_news",
      created: 1,
    });
    expect(sources.get("tg:bad_news")?.last_error).toBe("CHANNEL_PRIVATE");
    expect(client.state.disconnected).toBe(1);
  });

  it("короткий FLOOD_WAIT ждёт и повторяет запрос", async () => {
    const { db } = memoryDb();
    const slept: number[] = [];
    const client = fakeClient({
      byChannel: {
        fvt_news: [msg({ id: 4, text: "После паузы" })],
      },
      floodOnce: { channel: "fvt_news", error: { seconds: 2 } },
    });
    const summary = await runTgIngest(db, {
      config: config(["fvt_news"]),
      authorId: INGEST_AUTHOR_ID,
      client,
      sleep: async (ms) => {
        slept.push(ms);
      },
      log: () => {},
    });
    expect(slept).toEqual([2000]);
    expect(summary.perSource[0]).toMatchObject({ created: 1 });
    expect(client.state.history).toHaveLength(2);
  });

  it("длинный FLOOD_WAIT останавливает прогон с понятной ошибкой", async () => {
    const { db, sources } = memoryDb();
    const client = fakeClient({
      byChannel: {
        later: [msg({ id: 1, text: "Не должен читаться" })],
      },
      historyError: { fvt_news: { seconds: 120 } },
    });
    const summary = await runTgIngest(db, {
      config: config(["fvt_news", "later"]),
      authorId: INGEST_AUTHOR_ID,
      client,
      log: () => {},
    });
    expect(summary.perSource[0]?.error).toMatch(/FLOOD_WAIT: wait 120s/);
    expect(summary.perSource[1]?.error).toMatch(/FLOOD_WAIT: wait 120s/);
    expect(client.state.history.map((item) => item.username)).toEqual([
      "fvt_news",
    ]);
    expect(sources.get("tg:fvt_news")?.last_error).toMatch(/FLOOD_WAIT/);
    expect(client.state.disconnected).toBe(1);
  });

  it("limitPerSource передаётся в getChannelHistory", async () => {
    const { db } = memoryDb();
    const client = fakeClient({
      byChannel: {
        fvt_news: [
          msg({ id: 1, text: "Раз" }),
          msg({ id: 2, text: "Два" }),
          msg({ id: 3, text: "Три" }),
        ],
      },
    });
    const summary = await runTgIngest(db, {
      config: config(["fvt_news"]),
      authorId: INGEST_AUTHOR_ID,
      client,
      limitPerSource: 2,
      log: () => {},
    });
    expect(client.state.history[0]?.limit).toBe(2);
    expect(summary.perSource[0]?.fetched).toBe(2);
  });

  it("disconnect вызывается даже если connect падает", async () => {
    const { db } = memoryDb();
    const client = fakeClient({
      byChannel: {},
      connectError: new Error("auth"),
    });
    await expect(
      runTgIngest(db, {
        config: config(["fvt_news"]),
        authorId: INGEST_AUTHOR_ID,
        client,
        log: () => {},
      }),
    ).rejects.toThrow("auth");
    expect(client.state.disconnected).toBe(1);
  });

  it("пост без фото получает обложку fake-провайдера", async () => {
    const { createImageProvider } =
      await import("../../src/server/images/provider");
    const { db } = memoryDb();
    const client = fakeClient({
      byChannel: {
        fvt_news: [msg({ id: 10, text: "Первая новость факультета" })],
      },
    });
    const summary = await runTgIngest(db, {
      config: config(["fvt_news"]),
      authorId: INGEST_AUTHOR_ID,
      client,
      provider: createImageProvider({ provider: "fake" }),
      log: () => {},
    });
    expect(summary.perSource[0]).toMatchObject({
      created: 1,
      generated: 1,
      library: 0,
    });
  });

  it("без провайдера пост без фото получает обложку из библиотеки", async () => {
    const { db, writes } = memoryDb();
    const client = fakeClient({
      byChannel: {
        fvt_news: [msg({ id: 10, text: "Первая новость факультета" })],
      },
    });
    const summary = await runTgIngest(db, {
      config: config(["fvt_news"]),
      authorId: INGEST_AUTHOR_ID,
      client,
      log: () => {},
    });
    expect(summary.perSource[0]).toMatchObject({
      created: 1,
      generated: 0,
      library: 1,
    });
    expect(
      writes.some(
        (sql) =>
          sql.toLowerCase().startsWith("insert into images") &&
          sql.includes("images"),
      ),
    ).toBe(true);
  });

  it("падающий провайдер не роняет ingest и берёт библиотеку", async () => {
    const { db } = memoryDb();
    const client = fakeClient({
      byChannel: {
        fvt_news: [msg({ id: 10, text: "Первая новость факультета" })],
      },
    });
    const summary = await runTgIngest(db, {
      config: config(["fvt_news"]),
      authorId: INGEST_AUTHOR_ID,
      client,
      provider: failingProvider,
      log: () => {},
    });
    expect(summary.perSource[0]).toMatchObject({
      created: 1,
      generated: 0,
      library: 1,
    });
    expect(summary.perSource[0]?.error).toBeUndefined();
  });
});

describe.skipIf(!url)("runTgIngest + postgres", () => {
  const c = new Client({ connectionString: url });
  const createdSources: string[] = [];
  const createdPosts: string[] = [];
  const createdAssets: string[] = [];
  let mediaDir: string;

  beforeAll(async () => {
    mediaDir = await mkdtemp(join(tmpdir(), "fvt-tg-run-pg-"));
    process.env.MEDIA_DIR = mediaDir;
    await c.connect();
    await ensureIngestAuthor(c);
  });
  afterAll(async () => {
    if (createdPosts.length)
      await c.query("delete from announcements where id = any($1::uuid[])", [
        createdPosts,
      ]);
    if (createdSources.length)
      await c.query("delete from sources where id = any($1::uuid[])", [
        createdSources,
      ]);
    if (createdAssets.length)
      await c.query("delete from assets where id = any($1::text[])", [
        createdAssets,
      ]);
    await c.end();
    await rm(mediaDir, { recursive: true, force: true });
  });

  it("пишет pending_review, дедупит и сохраняет фото", async () => {
    const channel = "tg_run_" + randomUUID().slice(0, 8);
    const client = fakeClient({
      byChannel: {
        [channel]: [
          msg({ id: 21, text: "Новость пайплайна Telegram" }),
          msg({
            id: 22,
            text: "Концерт: кадр с мероприятия",
            hasPhoto: true,
          }),
        ],
      },
    });
    const first = await runTgIngest(c, {
      config: config([channel]),
      authorId: INGEST_AUTHOR_ID,
      client,
      log: () => {},
    });
    expect(first.perSource[0]).toMatchObject({
      created: 2,
      duplicate: 0,
      skipped: 0,
    });
    const source = (
      await c.query(
        "select id, cursor, last_error from sources where kind='tg' and external_id=$1",
        [channel],
      )
    ).rows[0];
    createdSources.push(source.id);
    expect(source.cursor).toBe("22");
    expect(source.last_error).toBeNull();
    const posts = (
      await c.query(
        `select a.id, a.status, a.category, a.source_url
         from announcements a
         join ingested i on i.announcement_id=a.id
         where i.source_id=$1
         order by a.source_url`,
        [source.id],
      )
    ).rows;
    expect(posts).toHaveLength(2);
    for (const post of posts) {
      createdPosts.push(post.id);
      expect(post.status).toBe("pending_review");
      expect(post.category).toBe("news");
    }
    const textImages = (
      await c.query(
        "select asset from images where post=$1 order by position",
        [posts.find((row) => String(row.source_url).endsWith("/21"))?.id],
      )
    ).rows;
    expect(textImages.length).toBeGreaterThan(0);
    expect(String(textImages[0].asset)).toMatch(/^g[0-9]+$/);
    const images = (
      await c.query(
        "select asset from images where post=$1 order by position",
        [posts.find((row) => String(row.source_url).endsWith("/22"))?.id],
      )
    ).rows;
    expect(images.length).toBeGreaterThan(1);
    expect(String(images[0].asset)).not.toMatch(/^g[0-9]+$/);
    expect(String(images[0].asset)).not.toMatch(/^s[0-9]+$/);
    expect(String(images[images.length - 1].asset)).toMatch(/^s[0-9]+$/);
    for (const row of [...textImages, ...images]) {
      const asset = String(row.asset);
      if (!/^g[0-9]+$/.test(asset) && !/^s[0-9]+$/.test(asset))
        createdAssets.push(asset);
    }

    const replay = fakeClient({
      byChannel: {
        [channel]: [
          msg({ id: 21, text: "Новость пайплайна Telegram" }),
          msg({
            id: 22,
            text: "Кадр с мероприятия",
            hasPhoto: true,
          }),
        ],
      },
    });
    await c.query("update sources set cursor=null where id=$1", [source.id]);
    const second = await runTgIngest(c, {
      config: config([channel]),
      authorId: INGEST_AUTHOR_ID,
      client: replay,
      log: () => {},
    });
    expect(second.perSource[0]).toMatchObject({
      created: 0,
      duplicate: 2,
    });
  });
});
