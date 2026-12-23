import {
  resolveNewsImages,
  type NewsCoverKind,
  type NewsImageLog,
} from "../images/news";
import type { ImageProvider } from "../images/provider";
import type { Queryable } from "../media";
import type { NormalizedPost } from "./types";

export type IngestCoverCounts = {
  generated: number;
  library: number;
};

export type ResolveIngestImagesOptions = {
  sourceTitle: string;
  photoAssetIds: string[];
  provider?: ImageProvider | null;
  dryRun?: boolean;
  noImages?: boolean;
  log?: NewsImageLog;
};

export type ResolveIngestImagesResult = {
  imageAssetIds: string[];
  cover: NewsCoverKind;
};

export function emptyCoverCounts(): IngestCoverCounts {
  return { generated: 0, library: 0 };
}

export function countCover(
  counts: IngestCoverCounts,
  cover: NewsCoverKind,
): void {
  if (cover === "generated") counts.generated += 1;
  else if (cover === "library") counts.library += 1;
}

/**
 * After post photos are saved: keep those photos first. Generate, then
 * library, only when the post has no photo. `--no-images` leaves the
 * downloaded photos as-is. Image errors stay inside resolveNewsImages;
 * ingest still stores the post.
 */
export async function resolveIngestImages(
  db: Queryable,
  post: Pick<
    NormalizedPost,
    "title" | "description" | "tags" | "sourceUrl" | "template"
  >,
  {
    sourceTitle,
    photoAssetIds,
    provider,
    dryRun = false,
    noImages = false,
    log,
  }: ResolveIngestImagesOptions,
): Promise<ResolveIngestImagesResult> {
  if (noImages) return { imageAssetIds: photoAssetIds, cover: "none" };
  const resolved = await resolveNewsImages(db, {
    post: {
      title: post.title,
      description: post.description,
      tags: post.tags,
      sourceUrl: post.sourceUrl,
      sourceTitle,
      template: post.template,
    },
    photoAssetIds,
    provider,
    dryRun,
    log,
  });
  return { imageAssetIds: resolved.imageAssetIds, cover: resolved.cover };
}
