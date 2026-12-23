import { mkdtemp, rm } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Queryable } from "../../src/server/media";
import type { ImageProvider } from "../../src/server/images/provider";
import type { VkConfig } from "../../src/server/ingest/config";
import {
  vkGroup,
  vkWallPost,
  type VkClient,
  type VkGroup,
  type VkWallPost,
  type WallCollectParams,
} from "../../src/server/ingest/vk/client";
import type { SourceRow } from "../../src/server/ingest/store";

const fixtures = join(dirname(fileURLToPath(import.meta.url)), "fixtures/vk");
const load = (name: string) =>
  JSON.parse(readFileSync(join(fixtures, name), "utf8")) as unknown;

const group = vkGroup.parse(load("normalize-group.json"));
const textPost = vkWallPost.parse(load("normalize-text.json"));
const photoPost = vkWallPost.parse(load("normalize-photo.json"));
const multiPhotoPost = vkWallPost.parse(load("normalize-multi-photo.json"));
const adsPost = vkWallPost.parse(load("normalize-ads.json"));
const emptyPost = vkWallPost.parse(load("normalize-empty.json"));

const store = vi.hoisted(() => ({
  ensureSource: vi.fn(),
  updateSourceCursor: vi.fn(),
  setSourceError: vi.fn(),
  storeIngestedPost: vi.fn(),
}));
const photos = vi.hoisted(() => ({
  saveIngestPhotos: vi.fn(),
}));

vi.mock("../../src/server/ingest/store", () => store);
vi.mock("../../src/server/ingest/photos", () => photos);

process.env.MEDIA_DIR = await mkdtemp(join(tmpdir(), "fvt-vk-run-"));

const { parseVkCursor, runVkIngest } =
  await import("../../src/server/ingest/vk/run");

const AUTHOR = "20060000-0000-4000-8000-00000000aa02";
const SOURCE_ID = "11111111-1111-4111-8111-111111111111";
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

const config = (groupIds: string[] = ["fvt_news"]): VkConfig => ({
  token: "test-token",
  groupIds,
});

function sourceRow(over: Partial<SourceRow> = {}): SourceRow {
  return {
    id: SOURCE_ID,
    kind: "vk",
    external_id: "100",
    title: group.name,
    enabled: true,
    cursor: null,
    last_error: null,
    created: new Date(),
    updated: new Date(),
    ...over,
  };
}

function fakeDb({
  source,
  ingested = [],
}: {
  source?: { id: string; cursor: string | null };
  ingested?: string[];
} = {}): Queryable & { writes: string[] } {
  const writes: string[] = [];
  return {
    writes,
    async query(sql: string, params?: unknown[]) {
      const text = sql.replace(/\s+/g, " ").trim().toLowerCase();
      if (text.startsWith("insert into assets")) {
        writes.push(sql);
        return {
          rows: [
            {
              id: String(params?.[0]),
              path: String(params?.[1]),
              title: String(params?.[2]),
              category: String(params?.[3]),
              owner: (params?.[4] as string | null) ?? null,
              source: (params?.[5] as string | null) ?? null,
              license: (params?.[6] as string | null) ?? null,
              sticker: false,
            },
          ],
          rowCount: 1,
        };
      }
      if (
        text.startsWith("insert") ||
        text.startsWith("update") ||
        text.startsWith("delete") ||
        text === "begin" ||
        text === "commit" ||
        text === "rollback"
      ) {
        writes.push(sql);
        throw new Error("unexpected write: " + sql);
      }
      if (text.includes("from sources")) {
        if (!source) return { rows: [], rowCount: 0 };
        return {
          rows: [{ id: source.id, cursor: source.cursor }],
          rowCount: 1,
        };
      }
      if (text.includes("from ingested")) {
        const externalId = String(params?.[1] ?? "");
        const hit = ingested.includes(externalId);
        return { rows: hit ? [{ "?column?": 1 }] : [], rowCount: hit ? 1 : 0 };
      }
      if (text.includes("from assets") && text.includes("^g[0-9]+$")) {
        return { rows: LIBRARY, rowCount: LIBRARY.length };
      }
      if (text.includes("sticker and active")) {
        return { rows: [], rowCount: 0 };
      }
      throw new Error("unexpected query: " + sql);
    },
  };
}

function fakeClient({
  groups = { fvt_news: group },
  walls = { 100: [photoPost, textPost, adsPost, emptyPost] },
}: {
  groups?: Record<string, VkGroup | Error>;
  walls?: Record<number, VkWallPost[]>;
} = {}): VkClient & { collectCalls: WallCollectParams[] } {
  const collectCalls: WallCollectParams[] = [];
  return {
    collectCalls,
    async groupsGetById(groupId) {
      const hit = groups[String(groupId)];
      if (!hit) throw new Error("VK group not found: " + groupId);
      if (hit instanceof Error) throw hit;
      return hit;
    },
    async wallGet() {
      throw new Error("wallGet is unused");
    },
    async wallCollect(params) {
      collectCalls.push(params);
      const owner = Math.abs(Number(params.ownerId));
      let posts = [...(walls[owner] ?? [])];
      if (params.since !== undefined)
        posts = posts.filter((post) => post.date >= params.since!);
      if (params.count !== undefined) posts = posts.slice(0, params.count);
      return posts;
    },
  };
}

beforeEach(() => {
  store.ensureSource.mockReset();
  store.updateSourceCursor.mockReset();
  store.setSourceError.mockReset();
  store.storeIngestedPost.mockReset();
  photos.saveIngestPhotos.mockReset();
  store.ensureSource.mockResolvedValue(sourceRow());
  store.updateSourceCursor.mockResolvedValue(undefined);
  store.setSourceError.mockResolvedValue(undefined);
  store.storeIngestedPost.mockResolvedValue({
    status: "created",
    announcementId: "ad-1",
  });
  photos.saveIngestPhotos.mockResolvedValue(["asset-1"]);
});

describe("parseVkCursor", () => {
  it("читает date:id и запасной unix-date", () => {
    expect(parseVkCursor("1700000400:41")).toEqual({
      date: 1700000400,
      postId: 41,
    });
    expect(parseVkCursor("1700000400")).toEqual({
      date: 1700000400,
      postId: 0,
    });
    expect(parseVkCursor(null)).toBeUndefined();
  });
});

describe("runVkIngest", () => {
  afterAll(async () => {
    if (process.env.MEDIA_DIR)
      await rm(process.env.MEDIA_DIR, { recursive: true, force: true });
  });

  it("нормализует посты, пропускает ads/empty и сохраняет фото", async () => {
    const client = fakeClient();
    const db = fakeDb();
    const summary = await runVkIngest(db, {
      config: config(),
      authorId: AUTHOR,
      client,
    });
    expect(summary.perSource).toEqual([
      {
        groupId: "fvt_news",
        fetched: 4,
        created: 2,
        duplicate: 0,
        skipped: 2,
        generated: 0,
        library: 1,
      },
    ]);
    expect(store.ensureSource).toHaveBeenCalledWith(db, {
      kind: "vk",
      externalId: "100",
      title: "ФВТ Новости",
    });
    expect(client.collectCalls[0]).toMatchObject({ ownerId: -100 });
    expect(photos.saveIngestPhotos).toHaveBeenCalledTimes(1);
    expect(photos.saveIngestPhotos.mock.calls[0][1]).toEqual([
      "https://example.invalid/w.jpg",
    ]);
    expect(store.storeIngestedPost).toHaveBeenCalledTimes(2);
    const storedIds = store.storeIngestedPost.mock.calls.map(
      (call) => call[1].imageAssetIds as string[],
    );
    expect(storedIds.some((ids) => ids[0] === "asset-1")).toBe(true);
    expect(storedIds.some((ids) => ids[0]?.startsWith("g"))).toBe(true);
    expect(storedIds.some((ids) => ids.includes("asset-1"))).toBe(true);
    expect(store.updateSourceCursor).toHaveBeenCalledWith(
      db,
      SOURCE_ID,
      "1700001200:49",
    );
    expect(store.setSourceError).not.toHaveBeenCalled();
  });

  it("передаёт since из курсора и считает duplicate", async () => {
    store.ensureSource.mockResolvedValue(
      sourceRow({ cursor: "1700000400:41" }),
    );
    store.storeIngestedPost
      .mockResolvedValueOnce({ status: "duplicate", announcementId: "ad-old" })
      .mockResolvedValueOnce({ status: "created", announcementId: "ad-new" });
    const client = fakeClient({
      walls: { 100: [photoPost, textPost] },
    });
    const summary = await runVkIngest(fakeDb(), {
      config: config(),
      authorId: AUTHOR,
      client,
    });
    expect(client.collectCalls[0]).toMatchObject({
      ownerId: -100,
      since: 1700000400,
    });
    expect(summary.perSource[0]).toMatchObject({
      fetched: 2,
      created: 1,
      duplicate: 1,
      skipped: 0,
      generated: 0,
      library: 1,
    });
  });

  it("dryRun считает без записи в БД и без скачивания фото", async () => {
    const db = fakeDb({
      source: { id: SOURCE_ID, cursor: "1700000400:41" },
      ingested: ["-100_41"],
    });
    const client = fakeClient({
      walls: { 100: [photoPost, textPost, adsPost] },
    });
    const summary = await runVkIngest(db, {
      config: config(),
      authorId: AUTHOR,
      client,
      dryRun: true,
    });
    expect(summary.perSource[0]).toEqual({
      groupId: "fvt_news",
      fetched: 3,
      created: 1,
      duplicate: 1,
      skipped: 1,
      generated: 0,
      library: 0,
    });
    expect(db.writes).toEqual([]);
    expect(store.ensureSource).not.toHaveBeenCalled();
    expect(store.storeIngestedPost).not.toHaveBeenCalled();
    expect(store.updateSourceCursor).not.toHaveBeenCalled();
    expect(photos.saveIngestPhotos).not.toHaveBeenCalled();
  });

  it("limitPerSource обрезает выборку стены", async () => {
    const client = fakeClient();
    const summary = await runVkIngest(fakeDb(), {
      config: config(),
      authorId: AUTHOR,
      client,
      limitPerSource: 2,
    });
    expect(client.collectCalls[0]).toMatchObject({ count: 2, maxPages: 1 });
    expect(summary.perSource[0].fetched).toBe(2);
    expect(summary.perSource[0].created).toBe(2);
  });

  it("пишет ошибку источника и продолжает следующий паблик", async () => {
    const other = vkGroup.parse({
      id: 200,
      name: "Другой паблик",
      screen_name: "other_news",
    });
    store.ensureSource.mockResolvedValueOnce(sourceRow()).mockResolvedValueOnce(
      sourceRow({
        id: "22222222-2222-4222-8222-222222222222",
        external_id: "200",
      }),
    );
    const client = fakeClient({
      groups: {
        fvt_news: group,
        other_news: other,
      },
      walls: {
        100: [textPost],
        200: [textPost],
      },
    });
    const originalCollect = client.wallCollect.bind(client);
    client.wallCollect = async (params) => {
      if (params.ownerId === -100) throw new Error("wall timeout");
      return originalCollect(params);
    };
    const db = fakeDb();
    const summary = await runVkIngest(db, {
      config: config(["fvt_news", "other_news"]),
      authorId: AUTHOR,
      client,
    });
    expect(summary.perSource).toEqual([
      {
        groupId: "fvt_news",
        fetched: 0,
        created: 0,
        duplicate: 0,
        skipped: 0,
        generated: 0,
        library: 0,
        error: "wall timeout",
      },
      {
        groupId: "other_news",
        fetched: 1,
        created: 1,
        duplicate: 0,
        skipped: 0,
        generated: 0,
        library: 1,
      },
    ]);
    expect(store.setSourceError).toHaveBeenCalledWith(
      db,
      SOURCE_ID,
      "wall timeout",
    );
    expect(store.updateSourceCursor).toHaveBeenCalledTimes(1);
  });

  it("пост без фото получает обложку fake-провайдера", async () => {
    const { createImageProvider } =
      await import("../../src/server/images/provider");
    const client = fakeClient({ walls: { 100: [textPost] } });
    const summary = await runVkIngest(fakeDb(), {
      config: config(),
      authorId: AUTHOR,
      client,
      provider: createImageProvider({ provider: "fake" }),
      log: () => {},
    });
    expect(summary.perSource[0]).toMatchObject({
      created: 1,
      generated: 1,
      library: 0,
    });
    const ids = store.storeIngestedPost.mock.calls[0][1]
      .imageAssetIds as string[];
    expect(ids.length).toBeGreaterThan(0);
    expect(ids[0]).not.toMatch(/^g/);
  });

  it("без провайдера пост без фото получает обложку из библиотеки", async () => {
    const client = fakeClient({ walls: { 100: [textPost] } });
    const summary = await runVkIngest(fakeDb(), {
      config: config(),
      authorId: AUTHOR,
      client,
      log: () => {},
    });
    expect(summary.perSource[0]).toMatchObject({
      created: 1,
      generated: 0,
      library: 1,
    });
    const ids = store.storeIngestedPost.mock.calls[0][1]
      .imageAssetIds as string[];
    expect(ids[0]).toMatch(/^g[0-9]+$/);
  });

  it("fake classify меняет print на photo и передаёт шаблон дальше", async () => {
    const { createClassifyProvider } =
      await import("../../src/server/ingest/classify/provider");
    const client = fakeClient({ walls: { 100: [multiPhotoPost] } });
    const summary = await runVkIngest(fakeDb(), {
      config: config(),
      authorId: AUTHOR,
      client,
      classify: createClassifyProvider({ provider: "fake" }),
      log: () => {},
    });
    expect(summary.perSource[0].created).toBe(1);
    const stored = store.storeIngestedPost.mock.calls[0][1].post as {
      template: string;
      title: string;
    };
    expect(stored.template).toBe("photo");
    expect(stored.title.length).toBeGreaterThan(0);
  });

  it("падающий провайдер не роняет ingest и берёт библиотеку", async () => {
    const client = fakeClient({ walls: { 100: [textPost] } });
    const summary = await runVkIngest(fakeDb(), {
      config: config(),
      authorId: AUTHOR,
      client,
      provider: failingProvider,
      log: () => {},
    });
    expect(summary.perSource[0]).toMatchObject({
      created: 1,
      generated: 0,
      library: 1,
    });
    expect(summary.perSource[0].error).toBeUndefined();
    const ids = store.storeIngestedPost.mock.calls[0][1]
      .imageAssetIds as string[];
    expect(ids[0]).toMatch(/^g[0-9]+$/);
  });
});
