import type { Queryable } from "../media";
import { pickLibraryAsset } from "./library";
import { saveStyledImage } from "./postprocess";
import {
  createImageProvider,
  type ImageProvider,
  type ImageProviderConfig,
} from "./provider";
import { buildImagePrompt } from "./prompt";
import { pickSticker } from "./sticker";

/** Photos on an announcement, including the generated or library cover. */
export const NEWS_PHOTO_MAX = 4;

export type NewsImagePost = {
  title: string;
  description: string;
  tags: string;
  sourceUrl: string;
  sourceTitle: string;
  template?: string | null;
};

export type NewsCoverKind = "generated" | "library" | "none";

export type NewsImageLog = (message: string, error?: unknown) => void;

export type ResolveNewsImagesOptions = {
  post: NewsImagePost;
  photoAssetIds: string[];
  provider?: ImageProvider | null;
  dryRun?: boolean;
  log?: NewsImageLog;
};

export type ResolveNewsImagesResult = {
  imageAssetIds: string[];
  cover: NewsCoverKind;
  stickerId: string | null;
};

function defaultLog(message: string, error?: unknown) {
  if (error !== undefined) console.error(message, error);
  else console.error(message);
}

function uniqueIds(ids: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const id of ids) {
    const value = id.trim();
    if (!value || seen.has(value)) continue;
    seen.add(value);
    out.push(value);
  }
  return out;
}

function assembleIds(
  photoAssetIds: string[],
  coverId: string | null,
  stickerId: string | null,
): string[] {
  const photos = uniqueIds([
    ...photoAssetIds,
    ...(photoAssetIds.length === 0 && coverId ? [coverId] : []),
  ]).slice(0, NEWS_PHOTO_MAX);
  if (stickerId && !photos.includes(stickerId)) photos.push(stickerId);
  return photos;
}

function usableProvider(
  provider: ImageProvider | null | undefined,
): provider is ImageProvider {
  return Boolean(provider && provider.name.trim() && provider.name !== "none");
}

/**
 * Build a generation provider from ingest image config.
 * `none`, a missing name, or a factory error yields `null` so ingest can fall back.
 */
export function createNewsImageProvider(
  config?: ImageProviderConfig | null,
): ImageProvider | null {
  const name = config?.provider?.trim();
  if (!name || name === "none") return null;
  try {
    return createImageProvider({ ...config, provider: name });
  } catch {
    return null;
  }
}

async function generateCover(
  db: Queryable,
  post: NewsImagePost,
  provider: ImageProvider,
  log: NewsImageLog,
): Promise<string | null> {
  try {
    const { prompt, negativePrompt } = buildImagePrompt({
      title: post.title,
      description: post.description,
      tags: post.tags,
    });
    const buffer = await provider.generate({ prompt, negativePrompt });
    if (!buffer?.length)
      throw new Error("Image provider returned an empty buffer");
    const title = post.title.trim() || post.sourceTitle.trim() || "Новость";
    const asset = await saveStyledImage(db, buffer, {
      source: post.sourceUrl,
      license: `сгенерировано: ${provider.name}`,
      title,
    });
    return asset.id;
  } catch (error) {
    log(`news image generation failed: ${post.sourceUrl}`, error);
    return null;
  }
}

async function libraryCover(
  db: Queryable,
  post: NewsImagePost,
  log: NewsImageLog,
): Promise<string | null> {
  try {
    return await pickLibraryAsset(db, {
      title: post.title,
      description: post.description,
      tags: post.tags,
    });
  } catch (error) {
    log(`news library pick failed: ${post.sourceUrl}`, error);
    return null;
  }
}

async function newsSticker(
  db: Queryable,
  post: NewsImagePost,
  log: NewsImageLog,
): Promise<string | null> {
  try {
    return await pickSticker(
      db,
      {
        title: post.title,
        description: post.description,
      },
      post.template,
    );
  } catch (error) {
    log(`news sticker pick failed: ${post.sourceUrl}`, error);
    return null;
  }
}

/**
 * Post photos first (≤4). Generate, else library, only when the post has
 * no photo. Optional sticker last. Image errors are logged; the post still stores.
 */
export async function resolveNewsImages(
  db: Queryable,
  {
    post,
    photoAssetIds,
    provider,
    dryRun = false,
    log = defaultLog,
  }: ResolveNewsImagesOptions,
): Promise<ResolveNewsImagesResult> {
  const photos = uniqueIds(photoAssetIds ?? []);
  try {
    let coverId: string | null = null;
    let cover: NewsCoverKind = "none";

    if (photos.length === 0) {
      if (!dryRun && usableProvider(provider)) {
        coverId = await generateCover(db, post, provider, log);
        if (coverId) cover = "generated";
      }

      if (!coverId) {
        coverId = await libraryCover(db, post, log);
        if (coverId) cover = "library";
      }
    }

    const stickerId = await newsSticker(db, post, log);
    return {
      imageAssetIds: assembleIds(photos, coverId, stickerId),
      cover,
      stickerId,
    };
  } catch (error) {
    log(`news images skipped: ${post.sourceUrl}`, error);
    return {
      imageAssetIds: assembleIds(photos, null, null),
      cover: "none",
      stickerId: null,
    };
  }
}
