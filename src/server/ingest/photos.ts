import sharp from "sharp";
import {
  STYLE_CANVAS_SIZE,
  STYLE_PADDING_RATIO,
  styleImage,
} from "../images/postprocess";
import { saveImage, type Queryable } from "../media";

export type ImageFetch = (
  input: string | URL | Request,
  init?: RequestInit,
) => Promise<Response>;

export type DownloadImageOptions = {
  fetch?: ImageFetch;
  maxBytes?: number;
  timeoutMs?: number;
};

export type IngestPhotoInput = string | Buffer;

export type SaveIngestPhotosOptions = {
  sourceUrl: string;
  sourceTitle: string;
  max?: number;
  fetch?: ImageFetch;
  maxBytes?: number;
  timeoutMs?: number;
  log?: (message: string, error?: unknown) => void;
};

export const DEFAULT_MAX_MB = 6;
export const DEFAULT_MAX_BYTES = DEFAULT_MAX_MB * 1048576;
export const DEFAULT_TIMEOUT_MS = 15_000;
export const INGEST_PHOTO_MAX = 4;
export const INGEST_ASSET_CATEGORY = "Новости";
export const MAX_REDIRECTS = 5;

const ALLOWED_HOST_SUFFIXES = [
  "userapi.com",
  "vk.com",
  "vk.me",
  "vkuserphoto.ru",
  "vkontakte.ru",
  "vk-cdn.net",
  "vk-cdn.me",
] as const;

const ALLOWED_CONTENT_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/gif",
]);

const SNIFFABLE_CONTENT_TYPES = new Set(["", "application/octet-stream"]);

export class DownloadImageError extends Error {
  constructor(
    message: string,
    public readonly url: string,
  ) {
    super(message);
    this.name = "DownloadImageError";
  }
}

function hostAllowed(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  return ALLOWED_HOST_SUFFIXES.some(
    (suffix) => host === suffix || host.endsWith("." + suffix),
  );
}

export function isAllowedImageUrl(value: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return false;
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return false;
  if (parsed.username || parsed.password) return false;
  if (!parsed.hostname) return false;
  return hostAllowed(parsed.hostname);
}

function contentTypeOf(header: string | null): string {
  return (header ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
}

function sniffImageType(data: Buffer): string | undefined {
  if (
    data.length >= 3 &&
    data[0] === 0xff &&
    data[1] === 0xd8 &&
    data[2] === 0xff
  )
    return "image/jpeg";
  if (
    data.length >= 8 &&
    data[0] === 0x89 &&
    data[1] === 0x50 &&
    data[2] === 0x4e &&
    data[3] === 0x47
  )
    return "image/png";
  if (
    data.length >= 6 &&
    data.subarray(0, 3).toString("ascii") === "GIF" &&
    (data.subarray(3, 6).toString("ascii") === "87a" ||
      data.subarray(3, 6).toString("ascii") === "89a")
  )
    return "image/gif";
  if (
    data.length >= 12 &&
    data.subarray(0, 4).toString("ascii") === "RIFF" &&
    data.subarray(8, 12).toString("ascii") === "WEBP"
  )
    return "image/webp";
  return undefined;
}

function assertImageBytes(data: Buffer, url: string, declaredType: string) {
  if (!data.length)
    throw new DownloadImageError("Пустой ответ изображения", url);
  const sniffed = sniffImageType(data);
  if (ALLOWED_CONTENT_TYPES.has(declaredType)) {
    if (!sniffed)
      throw new DownloadImageError("Ответ не является изображением", url);
    return;
  }
  if (SNIFFABLE_CONTENT_TYPES.has(declaredType) && sniffed) return;
  throw new DownloadImageError("Нужен JPEG, PNG, GIF или WebP", url);
}

function resolveMaxBytes(maxBytes: number | undefined): number {
  if (maxBytes === undefined) return DEFAULT_MAX_BYTES;
  if (!Number.isFinite(maxBytes) || maxBytes <= 0)
    throw new Error("maxBytes must be a positive number");
  return maxBytes;
}

function resolveTimeoutMs(timeoutMs: number | undefined): number {
  if (timeoutMs === undefined) return DEFAULT_TIMEOUT_MS;
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0)
    throw new Error("timeoutMs must be a positive number");
  return timeoutMs;
}

async function readLimited(
  res: Response,
  maxBytes: number,
  url: string,
): Promise<Buffer> {
  const declared = Number(res.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes)
    throw new DownloadImageError("Слишком большой файл", url);
  if (!res.body) {
    const data = Buffer.from(await res.arrayBuffer());
    if (data.length > maxBytes)
      throw new DownloadImageError("Слишком большой файл", url);
    return data;
  }
  const reader = res.body.getReader();
  const chunks: Buffer[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new DownloadImageError("Слишком большой файл", url);
      }
      chunks.push(Buffer.from(value));
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks, total);
}

function abortError(url: string): DownloadImageError {
  return new DownloadImageError("Превышено время загрузки изображения", url);
}

export async function downloadImage(
  url: string,
  {
    fetch: fetchFn = globalThis.fetch,
    maxBytes,
    timeoutMs,
  }: DownloadImageOptions = {},
): Promise<Buffer> {
  const limit = resolveMaxBytes(maxBytes);
  const timeout = resolveTimeoutMs(timeoutMs);
  if (!isAllowedImageUrl(url))
    throw new DownloadImageError("Хост изображения не разрешён", url);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  let current = url;
  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      if (!isAllowedImageUrl(current))
        throw new DownloadImageError("Хост изображения не разрешён", current);
      const res = await fetchFn(current, {
        method: "GET",
        redirect: "manual",
        signal: controller.signal,
        headers: { Accept: "image/jpeg,image/png,image/webp,image/gif" },
      });
      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get("location");
        if (!location)
          throw new DownloadImageError("Редирект без Location", current);
        current = new URL(location, current).href;
        continue;
      }
      if (!res.ok)
        throw new DownloadImageError(
          `HTTP ${res.status} при загрузке изображения`,
          current,
        );
      const declaredType = contentTypeOf(res.headers.get("content-type"));
      if (
        declaredType &&
        !ALLOWED_CONTENT_TYPES.has(declaredType) &&
        !SNIFFABLE_CONTENT_TYPES.has(declaredType)
      )
        throw new DownloadImageError("Нужен JPEG, PNG, GIF или WebP", current);
      const data = await readLimited(res, limit, current);
      assertImageBytes(data, current, declaredType);
      return data;
    }
    throw new DownloadImageError("Слишком много редиректов", url);
  } catch (error) {
    if (error instanceof DownloadImageError) throw error;
    if (controller.signal.aborted) throw abortError(url);
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

async function maxBytesFromSettings(db: Queryable): Promise<number> {
  try {
    const row = (await db.query("select max_mb from settings")).rows[0];
    const mb = Number(row?.max_mb);
    if (Number.isFinite(mb) && mb > 0) return mb * 1048576;
  } catch {
    /* settings may be unavailable in CLI mocks */
  }
  return DEFAULT_MAX_BYTES;
}

function defaultLog(message: string, error?: unknown) {
  if (error !== undefined) console.error(message, error);
  else console.error(message);
}

const WHITE = { r: 255, g: 255, b: 255, alpha: 1 };

/** Fit the whole photo on a white square when trim/style cannot cut it out. */
async function fitPhotoOnWhite(buffer: Buffer): Promise<Buffer> {
  const size = STYLE_CANVAS_SIZE;
  const pad = Math.max(1, Math.round(size * STYLE_PADDING_RATIO));
  const inner = size - pad * 2;
  const fitted = await sharp(buffer, {
    limitInputPixels: 24000000,
    failOn: "error",
  })
    .rotate()
    .flatten({ background: WHITE })
    .resize(inner, inner, { fit: "inside", withoutEnlargement: false })
    .png()
    .toBuffer();
  const { width = inner, height = inner } = await sharp(fitted).metadata();
  const left = Math.round((size - width) / 2);
  const top = Math.round((size - height) / 2);
  return sharp({
    create: { width: size, height: size, channels: 3, background: WHITE },
  })
    .composite([{ input: fitted, left, top }])
    .flatten({ background: WHITE })
    .removeAlpha()
    .png()
    .toBuffer();
}

async function styleIngestPhoto(buffer: Buffer): Promise<Buffer> {
  try {
    return await styleImage(buffer);
  } catch {
    return fitPhotoOnWhite(buffer);
  }
}

export async function saveIngestPhotos(
  db: Queryable,
  photos: IngestPhotoInput[],
  {
    sourceUrl,
    sourceTitle,
    max = INGEST_PHOTO_MAX,
    fetch: fetchFn,
    maxBytes,
    timeoutMs,
    log = defaultLog,
  }: SaveIngestPhotosOptions,
): Promise<string[]> {
  const cap = Math.max(0, Math.min(max, photos.length));
  const limit = maxBytes ?? (await maxBytesFromSettings(db));
  const license = `источник: ${sourceTitle.trim() || "источник"}`;
  const title = sourceTitle.trim() || "Фото";
  const ids: string[] = [];
  for (const photo of photos.slice(0, cap)) {
    try {
      const buffer = Buffer.isBuffer(photo)
        ? photo
        : await downloadImage(photo, {
            fetch: fetchFn,
            maxBytes: limit,
            timeoutMs,
          });
      if (buffer.length > limit)
        throw new DownloadImageError("Слишком большой файл", sourceUrl);
      if (!sniffImageType(buffer))
        throw new DownloadImageError(
          "Нужен JPEG, PNG, GIF или WebP",
          sourceUrl,
        );
      const styled = await styleIngestPhoto(buffer);
      const asset = await saveImage(db, styled, {
        owner: null,
        source: sourceUrl,
        license,
        title,
        category: INGEST_ASSET_CATEGORY,
      });
      ids.push(asset.id);
    } catch (error) {
      log(`ingest photo skipped: ${sourceUrl}`, error);
    }
  }
  return ids;
}
