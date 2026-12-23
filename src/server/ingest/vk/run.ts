import type { ImageProvider } from "../../images/provider";
import { classifyNormalizedPost } from "../classify/apply";
import type { ClassifyProvider } from "../classify/provider";
import type { VkConfig } from "../config";
import { countCover, emptyCoverCounts, resolveIngestImages } from "../images";
import { saveIngestPhotos } from "../photos";
import {
  ensureSource,
  setSourceError,
  storeIngestedPost,
  updateSourceCursor,
  type Queryable,
} from "../store";
import { isNormalizeSkip } from "../types";
import {
  createVkClient,
  type VkClient,
  type VkWallPost,
  type WallCollectParams,
} from "./client";
import { normalizeVkPost } from "./normalize";

export type VkIngestLog = (message: string, error?: unknown) => void;

export type RunVkIngestOptions = {
  config: VkConfig;
  authorId: string;
  dryRun?: boolean;
  limitPerSource?: number;
  client?: VkClient;
  log?: VkIngestLog;
  provider?: ImageProvider | null;
  noImages?: boolean;
  classify?: ClassifyProvider | null;
};

export type VkIngestSourceSummary = {
  groupId: string;
  fetched: number;
  created: number;
  duplicate: number;
  skipped: number;
  generated: number;
  library: number;
  error?: string;
};

export type VkIngestSummary = {
  perSource: VkIngestSourceSummary[];
};

type VkCursor = { date: number; postId: number };

const CURSOR_RE = /^(\d+):(\d+)$/;

export function encodeVkCursor(date: number, postId: number): string {
  return `${date}:${postId}`;
}

export function parseVkCursor(
  cursor: string | null | undefined,
): VkCursor | undefined {
  if (!cursor) return undefined;
  const trimmed = cursor.trim();
  const match = CURSOR_RE.exec(trimmed);
  if (match) return { date: Number(match[1]), postId: Number(match[2]) };
  const asDate = Number(trimmed);
  if (Number.isInteger(asDate) && asDate > 0)
    return { date: asDate, postId: 0 };
  return undefined;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function newestPost(posts: VkWallPost[]): VkWallPost | undefined {
  let best: VkWallPost | undefined;
  for (const post of posts) {
    if (
      !best ||
      post.date > best.date ||
      (post.date === best.date && post.id > best.id)
    )
      best = post;
  }
  return best;
}

function collectParams(
  groupId: number,
  cursor: VkCursor | undefined,
  limitPerSource: number | undefined,
): WallCollectParams | undefined {
  if (limitPerSource !== undefined && limitPerSource <= 0) return undefined;
  const params: WallCollectParams = { ownerId: -groupId };
  if (cursor) params.since = cursor.date;
  if (limitPerSource !== undefined) {
    const cap = Math.floor(limitPerSource);
    params.count = Math.min(cap, 100);
    params.maxPages = Math.ceil(cap / params.count);
  }
  return params;
}

async function readSource(
  db: Queryable,
  externalId: string,
): Promise<{ id: string; cursor: string | null } | undefined> {
  const row = (
    await db.query(
      "select id, cursor from sources where kind=$1 and external_id=$2",
      ["vk", externalId],
    )
  ).rows[0];
  if (!row) return undefined;
  return {
    id: String(row.id),
    cursor: (row.cursor as string | null) ?? null,
  };
}

async function alreadyIngested(
  db: Queryable,
  sourceId: string,
  externalPostId: string,
): Promise<boolean> {
  const hit = await db.query(
    "select 1 from ingested where source_id=$1 and external_post_id=$2",
    [sourceId, externalPostId],
  );
  return Boolean(hit.rowCount);
}

export async function runVkIngest(
  db: Queryable,
  {
    config,
    authorId,
    dryRun = false,
    limitPerSource,
    client,
    log,
    provider,
    noImages = false,
    classify,
  }: RunVkIngestOptions,
): Promise<VkIngestSummary> {
  const vk = client ?? createVkClient({ token: config.token });
  const perSource: VkIngestSourceSummary[] = [];

  for (const groupId of config.groupIds) {
    const summary: VkIngestSourceSummary = {
      groupId,
      fetched: 0,
      created: 0,
      duplicate: 0,
      skipped: 0,
      ...emptyCoverCounts(),
    };
    let sourceId: string | undefined;
    try {
      const group = await vk.groupsGetById(groupId);
      const externalId = String(group.id);
      let cursorValue: string | null = null;

      if (dryRun) {
        const existing = await readSource(db, externalId);
        sourceId = existing?.id;
        cursorValue = existing?.cursor ?? null;
      } else {
        const source = await ensureSource(db, {
          kind: "vk",
          externalId,
          title: group.name,
        });
        sourceId = source.id;
        cursorValue = source.cursor;
      }

      const cursor = parseVkCursor(cursorValue);
      const params = collectParams(group.id, cursor, limitPerSource);
      let posts = params ? await vk.wallCollect(params) : [];
      if (limitPerSource !== undefined)
        posts = posts.slice(0, Math.max(0, Math.floor(limitPerSource)));
      summary.fetched = posts.length;

      for (const post of posts) {
        const normalized = normalizeVkPost(post, group);
        if (isNormalizeSkip(normalized)) {
          summary.skipped += 1;
          continue;
        }
        if (dryRun) {
          if (
            sourceId &&
            (await alreadyIngested(db, sourceId, normalized.externalId))
          )
            summary.duplicate += 1;
          else summary.created += 1;
          continue;
        }
        const classified = await classifyNormalizedPost(
          normalized,
          classify,
          log,
        );
        const photoAssetIds = classified.photoUrls.length
          ? await saveIngestPhotos(db, classified.photoUrls, {
              sourceUrl: classified.sourceUrl,
              sourceTitle: group.name,
              log,
            })
          : [];
        const images = await resolveIngestImages(db, classified, {
          sourceTitle: group.name,
          photoAssetIds,
          provider,
          dryRun,
          noImages,
          log,
        });
        if (!sourceId) throw new Error("VK source is missing");
        const stored = await storeIngestedPost(db, {
          sourceId,
          authorId,
          post: { ...classified, raw: post },
          imageAssetIds: images.imageAssetIds,
        });
        if (stored.status === "duplicate") summary.duplicate += 1;
        else {
          summary.created += 1;
          countCover(summary, images.cover);
        }
      }

      if (!dryRun && sourceId) {
        const newest = newestPost(posts);
        const next = newest
          ? encodeVkCursor(newest.date, newest.id)
          : cursorValue;
        await updateSourceCursor(db, sourceId, next);
      }
    } catch (error) {
      const message = errorMessage(error);
      summary.error = message;
      log?.(`vk ingest ${groupId}: ${message}`, error);
      if (!dryRun && sourceId) {
        try {
          await setSourceError(db, sourceId, message);
        } catch (writeError) {
          log?.(
            `vk ingest ${groupId}: не удалось записать ошибку источника`,
            writeError,
          );
        }
      }
    }
    perSource.push(summary);
  }

  return { perSource };
}
