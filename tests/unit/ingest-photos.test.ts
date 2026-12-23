import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import sharp from "sharp";
import type { Queryable, SavedAsset } from "../../src/server/media";
import type { ImageFetch } from "../../src/server/ingest/photos";

const fixture = await readFile(new URL("./fixtures/tiny.png", import.meta.url));
const VK_PHOTO = "https://sun9-1.userapi.com/impg/tiny.png";

let mediaDir: string;
let downloadImage: typeof import("../../src/server/ingest/photos").downloadImage;
let saveIngestPhotos: typeof import("../../src/server/ingest/photos").saveIngestPhotos;
let isAllowedImageUrl: typeof import("../../src/server/ingest/photos").isAllowedImageUrl;
let DownloadImageError: typeof import("../../src/server/ingest/photos").DownloadImageError;
let DEFAULT_MAX_BYTES: number;

function imageResponse(
  body: Buffer,
  {
    status = 200,
    type = "image/png",
    headers = {},
  }: { status?: number; type?: string; headers?: Record<string, string> } = {},
) {
  return new Response(new Uint8Array(body), {
    status,
    headers: { "Content-Type": type, ...headers },
  });
}

function mockFetch(
  handler: (url: string, init?: RequestInit) => Response | Promise<Response>,
): { fetch: ImageFetch; calls: string[] } {
  const calls: string[] = [];
  const fetch: ImageFetch = async (input, init) => {
    const url = String(input);
    calls.push(url);
    return handler(url, init);
  };
  return { fetch, calls };
}

function mockDb({ maxMb = 6 }: { maxMb?: number } = {}) {
  const calls: { sql: string; params?: unknown[] }[] = [];
  const db: Queryable = {
    async query(sql: string, params?: unknown[]) {
      calls.push({ sql, params });
      if (sql.includes("max_mb"))
        return { rows: [{ max_mb: maxMb }], rowCount: 1 };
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
  mediaDir = await mkdtemp(join(tmpdir(), "fvt-ingest-photos-"));
  process.env.MEDIA_DIR = mediaDir;
  ({
    downloadImage,
    saveIngestPhotos,
    isAllowedImageUrl,
    DownloadImageError,
    DEFAULT_MAX_BYTES,
  } = await import("../../src/server/ingest/photos"));
});

afterAll(async () => {
  await rm(mediaDir, { recursive: true, force: true });
});

describe("isAllowedImageUrl", () => {
  it("пускает CDN VK и отклоняет чужие хосты", () => {
    expect(isAllowedImageUrl("https://sun9-12.userapi.com/a.jpg")).toBe(true);
    expect(isAllowedImageUrl("https://pp.userapi.com/a.jpg")).toBe(true);
    expect(isAllowedImageUrl("https://vk.com/photo.jpg")).toBe(true);
    expect(isAllowedImageUrl("https://cs1.vk.me/a.jpg")).toBe(true);
    expect(isAllowedImageUrl("https://sun1.vkuserphoto.ru/a.jpg")).toBe(true);
    expect(isAllowedImageUrl("https://example.invalid/a.jpg")).toBe(false);
    expect(isAllowedImageUrl("https://eviluserapi.com/a.jpg")).toBe(false);
    expect(isAllowedImageUrl("https://vk.com.evil.example/a.jpg")).toBe(false);
    expect(isAllowedImageUrl("file:///etc/passwd")).toBe(false);
    expect(isAllowedImageUrl("https://user:pass@vk.com/a.jpg")).toBe(false);
  });
});

describe("downloadImage", () => {
  it("скачивает PNG с разрешённого хоста", async () => {
    const { fetch, calls } = mockFetch(() => imageResponse(fixture));
    const data = await downloadImage(VK_PHOTO, { fetch, maxBytes: 1024 });
    expect(data.equals(fixture)).toBe(true);
    expect(calls).toEqual([VK_PHOTO]);
  });

  it("не ходит в сеть для запрещённого хоста", async () => {
    const { fetch, calls } = mockFetch(() => imageResponse(fixture));
    await expect(
      downloadImage("https://example.invalid/tiny.png", { fetch }),
    ).rejects.toBeInstanceOf(DownloadImageError);
    expect(calls).toEqual([]);
  });

  it("отклоняет недопустимый content-type", async () => {
    const { fetch } = mockFetch(() =>
      imageResponse(fixture, { type: "text/html" }),
    );
    await expect(downloadImage(VK_PHOTO, { fetch })).rejects.toMatchObject({
      message: "Нужен JPEG, PNG, GIF или WebP",
    });
  });

  it("принимает octet-stream, если байты — PNG", async () => {
    const { fetch } = mockFetch(() =>
      imageResponse(fixture, { type: "application/octet-stream" }),
    );
    const data = await downloadImage(VK_PHOTO, { fetch });
    expect(data.equals(fixture)).toBe(true);
  });

  it("режет файл по Content-Length", async () => {
    const { fetch } = mockFetch(() =>
      imageResponse(fixture, {
        headers: { "Content-Length": "99999" },
      }),
    );
    await expect(
      downloadImage(VK_PHOTO, { fetch, maxBytes: 16 }),
    ).rejects.toMatchObject({ message: "Слишком большой файл" });
  });

  it("режет тело больше maxBytes", async () => {
    const { fetch } = mockFetch(() => imageResponse(fixture));
    await expect(
      downloadImage(VK_PHOTO, { fetch, maxBytes: 8 }),
    ).rejects.toMatchObject({ message: "Слишком большой файл" });
  });

  it("следует редиректу на разрешённый хост", async () => {
    const next = "https://sun9-2.userapi.com/impg/tiny.png";
    const { fetch, calls } = mockFetch((url) => {
      if (url === VK_PHOTO)
        return new Response(null, {
          status: 302,
          headers: { Location: next },
        });
      return imageResponse(fixture);
    });
    const data = await downloadImage(VK_PHOTO, { fetch });
    expect(data.equals(fixture)).toBe(true);
    expect(calls).toEqual([VK_PHOTO, next]);
  });

  it("не следует редиректу на чужой хост", async () => {
    const { fetch, calls } = mockFetch(
      () =>
        new Response(null, {
          status: 302,
          headers: { Location: "https://evil.example/steal" },
        }),
    );
    await expect(downloadImage(VK_PHOTO, { fetch })).rejects.toMatchObject({
      message: "Хост изображения не разрешён",
    });
    expect(calls).toEqual([VK_PHOTO]);
  });

  it("обрывает загрузку по timeoutMs", async () => {
    const fetch: ImageFetch = (_url, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          reject(Object.assign(new Error("aborted"), { name: "AbortError" }));
        });
      });
    await expect(
      downloadImage(VK_PHOTO, { fetch, timeoutMs: 20 }),
    ).rejects.toMatchObject({
      message: "Превышено время загрузки изображения",
    });
  });

  it("по умолчанию ограничивает размер как settings.max_mb = 6", () => {
    expect(DEFAULT_MAX_BYTES).toBe(6 * 1048576);
  });
});

describe("saveIngestPhotos", () => {
  it("сохраняет URL через saveImage с owner null и лицензией паблика", async () => {
    const { db, calls } = mockDb();
    const { fetch } = mockFetch(() => imageResponse(fixture));
    const ids = await saveIngestPhotos(db, [VK_PHOTO], {
      sourceUrl: "https://vk.com/wall-100_42",
      sourceTitle: "ФВТ Новости",
      fetch,
    });
    expect(ids).toHaveLength(1);
    const insert = calls.find((c) => c.sql.includes("insert into assets"));
    expect(insert?.params?.[3]).toBe("Новости");
    expect(insert?.params?.[4]).toBeNull();
    expect(insert?.params?.[5]).toBe("https://vk.com/wall-100_42");
    expect(insert?.params?.[6]).toBe("источник: ФВТ Новости");
    expect(insert?.params?.[2]).toBe("ФВТ Новости");
    const styled = await readFile(join(mediaDir, ids[0] + "-600.webp"));
    const meta = await sharp(styled).metadata();
    expect(meta.width).toBe(350);
    expect(meta.height).toBe(350);
    const { data } = await sharp(styled)
      .raw()
      .toBuffer({ resolveWithObject: true });
    expect(data[0]).toBeGreaterThan(250);
    expect(data[1]).toBeGreaterThan(250);
    expect(data[2]).toBeGreaterThan(250);
  });

  it("принимает уже скачанные Buffer без fetch", async () => {
    const { db, calls } = mockDb();
    const fetch = vi.fn();
    const ids = await saveIngestPhotos(db, [fixture], {
      sourceUrl: "https://t.me/fvt_news/7",
      sourceTitle: "fvt_news",
      fetch,
    });
    expect(ids).toHaveLength(1);
    expect(fetch).not.toHaveBeenCalled();
    expect(calls.some((c) => c.sql.includes("insert into assets"))).toBe(true);
  });

  it("пропускает сбой и сохраняет остальные", async () => {
    const { db } = mockDb();
    const logs: string[] = [];
    const { fetch } = mockFetch((url) => {
      if (url.includes("bad"))
        return imageResponse(fixture, { type: "text/plain" });
      return imageResponse(fixture);
    });
    const ids = await saveIngestPhotos(
      db,
      [
        "https://sun9-1.userapi.com/bad.png",
        VK_PHOTO,
        Buffer.from("not-an-image"),
      ],
      {
        sourceUrl: "https://vk.com/wall-100_1",
        sourceTitle: "Паблик",
        fetch,
        log: (message) => logs.push(message),
      },
    );
    expect(ids).toHaveLength(1);
    expect(logs).toHaveLength(2);
  });

  it("берёт не больше max фото", async () => {
    const { db } = mockDb();
    const { fetch, calls } = mockFetch(() => imageResponse(fixture));
    const urls = [1, 2, 3, 4, 5].map(
      (n) => `https://sun9-1.userapi.com/p${n}.png`,
    );
    const ids = await saveIngestPhotos(db, urls, {
      sourceUrl: "https://vk.com/wall-100_2",
      sourceTitle: "Паблик",
      fetch,
      max: 4,
    });
    expect(ids).toHaveLength(4);
    expect(calls).toHaveLength(4);
  });

  it("фото с пёстрым фоном кладёт на белый квадрат и не падает", async () => {
    const { db } = mockDb();
    const busy = await sharp({
      create: {
        width: 120,
        height: 80,
        channels: 3,
        background: { r: 40, g: 110, b: 50 },
      },
    })
      .composite([
        {
          input: await sharp({
            create: {
              width: 36,
              height: 24,
              channels: 3,
              background: { r: 20, g: 70, b: 180 },
            },
          })
            .png()
            .toBuffer(),
          left: 40,
          top: 28,
        },
      ])
      .png()
      .toBuffer();
    const ids = await saveIngestPhotos(db, [busy], {
      sourceUrl: "https://vk.com/wall-100_9",
      sourceTitle: "Паблик",
    });
    expect(ids).toHaveLength(1);
    const styled = await readFile(join(mediaDir, ids[0] + "-600.webp"));
    const meta = await sharp(styled).metadata();
    expect(meta.width).toBe(350);
    expect(meta.height).toBe(350);
    const { data } = await sharp(styled)
      .raw()
      .toBuffer({ resolveWithObject: true });
    expect(data[0]).toBeGreaterThan(250);
    expect(data[1]).toBeGreaterThan(250);
    expect(data[2]).toBeGreaterThan(250);
  });

  it("берёт лимит размера из settings.max_mb", async () => {
    const { db } = mockDb({ maxMb: 1 });
    const { fetch } = mockFetch(() =>
      imageResponse(fixture, { headers: { "Content-Length": "2000000" } }),
    );
    const logs: unknown[] = [];
    const ids = await saveIngestPhotos(db, [VK_PHOTO], {
      sourceUrl: "https://vk.com/wall-100_3",
      sourceTitle: "Паблик",
      fetch,
      log: (_message, error) => logs.push(error),
    });
    expect(ids).toEqual([]);
    expect(logs[0]).toMatchObject({ message: "Слишком большой файл" });
  });
});
