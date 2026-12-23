import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Queryable, SavedAsset } from "../../src/server/media";
import type { ImageProvider } from "../../src/server/images/provider";
import type { NewsImagePost } from "../../src/server/images/news";

const catalog = [
  {
    id: "g24",
    title: "Пицца",
    tags: "Пицца Еда",
    category: "Еда",
  },
  {
    id: "g32",
    title: "Учебники",
    tags: "Учебники Учёба",
    category: "Учёба",
  },
];

const post = (over: Partial<NewsImagePost> = {}): NewsImagePost => ({
  title: "Пицца в холле",
  description: "Раздаём пиццу после пар",
  tags: "еда",
  sourceUrl: "https://vk.com/wall-1_2",
  sourceTitle: "ФВТ",
  ...over,
});

function mockDb({
  library = catalog,
  sticker = "s1" as string | null,
  failLibrary = false,
  failSticker = false,
}: {
  library?: typeof catalog;
  sticker?: string | null;
  failLibrary?: boolean;
  failSticker?: boolean;
} = {}) {
  const calls: { sql: string; params?: unknown[] }[] = [];
  const db: Queryable = {
    async query(sql: string, params?: unknown[]) {
      calls.push({ sql, params });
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
      if (sql.includes("^g[0-9]+$") || sql.includes("id ~")) {
        if (failLibrary) throw new Error("library down");
        return { rows: library, rowCount: library.length };
      }
      if (sql.includes("sticker and active")) {
        if (failSticker) throw new Error("sticker down");
        if (sticker && params?.[0] === sticker)
          return { rows: [{ id: sticker }], rowCount: 1 };
        return { rows: [], rowCount: 0 };
      }
      throw new Error("unexpected query: " + sql);
    },
  };
  return { db, calls };
}

const failingProvider: ImageProvider = {
  name: "boom",
  async generate() {
    throw new Error("provider exploded");
  },
};

let mediaDir: string;
let resolveNewsImages: typeof import("../../src/server/images/news").resolveNewsImages;
let createNewsImageProvider: typeof import("../../src/server/images/news").createNewsImageProvider;
let createImageProvider: typeof import("../../src/server/images/provider").createImageProvider;
let NEWS_PHOTO_MAX: number;

beforeAll(async () => {
  mediaDir = await mkdtemp(join(tmpdir(), "fvt-news-images-"));
  process.env.MEDIA_DIR = mediaDir;
  ({ resolveNewsImages, createNewsImageProvider, NEWS_PHOTO_MAX } =
    await import("../../src/server/images/news"));
  ({ createImageProvider } = await import("../../src/server/images/provider"));
});

afterAll(async () => {
  await rm(mediaDir, { recursive: true, force: true });
});

describe("createNewsImageProvider", () => {
  it("null для none и пустого конфига", () => {
    expect(createNewsImageProvider()).toBeNull();
    expect(createNewsImageProvider(null)).toBeNull();
    expect(createNewsImageProvider({})).toBeNull();
    expect(createNewsImageProvider({ provider: "none" })).toBeNull();
    expect(createNewsImageProvider({ provider: "  " })).toBeNull();
  });
  it("fake собирается из конфига", () => {
    expect(createNewsImageProvider({ provider: "fake" })?.name).toBe("fake");
  });
  it("ошибка фабрики не роняет ingest", () => {
    expect(createNewsImageProvider({ provider: "openai" })).toBeNull();
    expect(createNewsImageProvider({ provider: "unknown" })).toBeNull();
  });
});

describe("resolveNewsImages", () => {
  it("фото поста идут первыми, генерация не нужна", async () => {
    const { db, calls } = mockDb();
    const generate = vi.fn(async () => Buffer.from("nope"));
    const result = await resolveNewsImages(db, {
      post: post({ title: "Концерт в актовом зале", description: "Пицца" }),
      photoAssetIds: ["photo-a", "photo-b"],
      provider: { name: "fake", generate },
    });
    expect(generate).not.toHaveBeenCalled();
    expect(result.cover).toBe("none");
    expect(result.stickerId).toBe("s1");
    expect(result.imageAssetIds).toEqual(["photo-a", "photo-b", "s1"]);
    expect(calls.some((c) => c.sql.includes("insert into assets"))).toBe(false);
  });

  it("без фото fake генерирует обложку, затем наклейку", async () => {
    const { db, calls } = mockDb();
    const provider = createImageProvider({ provider: "fake" });
    const result = await resolveNewsImages(db, {
      post: post({ title: "Концерт в актовом зале", description: "Пицца" }),
      photoAssetIds: [],
      provider,
    });
    expect(result.cover).toBe("generated");
    expect(result.stickerId).toBe("s1");
    expect(result.imageAssetIds).toHaveLength(2);
    const insert = calls.find((c) => c.sql.includes("insert into assets"));
    expect(insert?.params?.[2]).toBe("Концерт в актовом зале");
    expect(insert?.params?.[5]).toBe("https://vk.com/wall-1_2");
    expect(insert?.params?.[6]).toBe("сгенерировано: fake");
    expect(result.imageAssetIds[0]).toBe(insert?.params?.[0]);
    expect(result.imageAssetIds[1]).toBe("s1");
  });

  it("падающий провайдер без фото: обложка из библиотеки, ingest не бросает", async () => {
    const { db } = mockDb();
    const log = vi.fn();
    const result = await resolveNewsImages(db, {
      post: post(),
      photoAssetIds: [],
      provider: failingProvider,
      log,
    });
    expect(result.cover).toBe("library");
    expect(result.imageAssetIds[0]).toBe("g24");
    expect(log).toHaveBeenCalled();
    expect(String(log.mock.calls[0]?.[0])).toMatch(/generation failed/);
  });

  it("с фото падающий провайдер не подменяет кадр библиотекой", async () => {
    const { db } = mockDb();
    const log = vi.fn();
    const result = await resolveNewsImages(db, {
      post: post(),
      photoAssetIds: ["photo-a"],
      provider: failingProvider,
      log,
    });
    expect(result.cover).toBe("none");
    expect(result.imageAssetIds[0]).toBe("photo-a");
    expect(result.imageAssetIds).not.toContain("g24");
    expect(log).not.toHaveBeenCalled();
  });

  it("без провайдера берёт библиотеку", async () => {
    const { db, calls } = mockDb({ sticker: null });
    const result = await resolveNewsImages(db, {
      post: post(),
      photoAssetIds: [],
    });
    expect(result.cover).toBe("library");
    expect(result.stickerId).toBeNull();
    expect(result.imageAssetIds).toEqual(["g24"]);
    expect(calls.some((c) => c.sql.includes("insert into assets"))).toBe(false);
  });

  it("режет фото до четырёх, без обложки поверх них", async () => {
    const { db } = mockDb({ sticker: null });
    const result = await resolveNewsImages(db, {
      post: post(),
      photoAssetIds: ["p1", "p2", "p3", "p4", "p5"],
    });
    expect(NEWS_PHOTO_MAX).toBe(4);
    expect(result.cover).toBe("none");
    expect(result.imageAssetIds).toEqual(["p1", "p2", "p3", "p4"]);
  });

  it("dryRun с фото не генерирует и не берёт библиотеку", async () => {
    const { db, calls } = mockDb({ sticker: null });
    const generate = vi.fn(async () => Buffer.from("nope"));
    const result = await resolveNewsImages(db, {
      post: post(),
      photoAssetIds: ["p1"],
      provider: { name: "fake", generate },
      dryRun: true,
    });
    expect(generate).not.toHaveBeenCalled();
    expect(result.cover).toBe("none");
    expect(result.imageAssetIds).toEqual(["p1"]);
    expect(calls.some((c) => c.sql.includes("insert into assets"))).toBe(false);
  });

  it("dryRun без фото не генерирует и берёт библиотеку", async () => {
    const { db, calls } = mockDb({ sticker: null });
    const generate = vi.fn(async () => Buffer.from("nope"));
    const result = await resolveNewsImages(db, {
      post: post(),
      photoAssetIds: [],
      provider: { name: "fake", generate },
      dryRun: true,
    });
    expect(generate).not.toHaveBeenCalled();
    expect(result.cover).toBe("library");
    expect(result.imageAssetIds).toEqual(["g24"]);
    expect(calls.some((c) => c.sql.includes("insert into assets"))).toBe(false);
  });

  it("pro без тона всё равно кладёт смайл, если шаблон передан", async () => {
    const { db } = mockDb({ sticker: "s15" });
    const result = await resolveNewsImages(db, {
      post: post({ template: "pro" }),
      photoAssetIds: [],
    });
    expect(result.stickerId).toBe("s15");
    expect(result.imageAssetIds).toContain("s15");
  });

  it("ошибки библиотеки и наклейки деградируют без throw", async () => {
    const { db } = mockDb({ failLibrary: true, failSticker: true });
    const log = vi.fn();
    await expect(
      resolveNewsImages(db, {
        post: post({ title: "Концерт" }),
        photoAssetIds: [],
        log,
      }),
    ).resolves.toEqual({
      imageAssetIds: [],
      cover: "none",
      stickerId: null,
    });
    expect(log.mock.calls.length).toBeGreaterThanOrEqual(2);
  });
});
