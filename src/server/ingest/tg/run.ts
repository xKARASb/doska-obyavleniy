/**
 * Пайплайн ingest Telegram: история каналов → альбомы → нормализация → фото → store.
 * CLI (`scripts/ingest.ts`) подключает этот модуль отдельно.
 */
import type { ImageProvider } from "../../images/provider";
import { classifyNormalizedPost } from "../classify/apply";
import type { ClassifyProvider } from "../classify/provider";
import type { TgConfig } from "../config";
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
  connect as tgConnect,
  disconnect as tgDisconnect,
  downloadPhoto as tgDownloadPhoto,
  getChannelHistory as tgGetChannelHistory,
  type TgChannelMessage,
  type TgHistoryOptions,
} from "./client";
import { groupAlbums, normalizeTgPost, type TgGroupedPost } from "./normalize";

export type TgIngestClient = {
  connect(apiId: number, apiHash: string, session: string): Promise<void>;
  getChannelHistory(
    username: string,
    options?: TgHistoryOptions,
  ): Promise<TgChannelMessage[]>;
  downloadPhoto(message: TgChannelMessage): Promise<Buffer>;
  disconnect(): Promise<void>;
};

export type TgIngestLog = (message: string, error?: unknown) => void;

export type RunTgIngestOptions = {
  config: TgConfig;
  authorId: string;
  dryRun?: boolean;
  limitPerSource?: number;
  client?: TgIngestClient;
  log?: TgIngestLog;
  /** Для тестов: подмена паузы при коротком FLOOD_WAIT. */
  sleep?: (ms: number) => Promise<void>;
  provider?: ImageProvider | null;
  noImages?: boolean;
  classify?: ClassifyProvider | null;
};

export type TgIngestSourceSummary = {
  channel: string;
  fetched: number;
  created: number;
  duplicate: number;
  skipped: number;
  generated: number;
  library: number;
  error?: string;
};

export type TgIngestSummary = {
  perSource: TgIngestSourceSummary[];
};

const defaultClient: TgIngestClient = {
  connect: tgConnect,
  getChannelHistory: tgGetChannelHistory,
  downloadPhoto: tgDownloadPhoto,
  disconnect: tgDisconnect,
};

/** GramJS сам ждёт FloodWait короче 60 с; более длинные — останавливаем прогон. */
export const FLOOD_WAIT_SLEEP_MAX_SEC = 60;

const defaultSleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

function defaultLog(message: string, error?: unknown) {
  if (error !== undefined) console.error(message, error);
  else console.error(message);
}

export function channelUsername(username: string): string {
  const trimmed = username.trim().replace(/^@/, "");
  const fromUrl = trimmed.match(
    /^(?:https?:\/\/)?(?:t\.me|telegram\.me)\/(?:s\/)?([A-Za-z0-9_]+)\/?$/i,
  );
  return fromUrl ? fromUrl[1] : trimmed;
}

export function floodWaitSeconds(error: unknown): number | undefined {
  if (error && typeof error === "object") {
    const seconds = (error as { seconds?: unknown }).seconds;
    if (typeof seconds === "number" && Number.isFinite(seconds) && seconds >= 0)
      return seconds;
  }
  const text =
    error instanceof Error
      ? `${error.message} ${"errorMessage" in error ? String((error as { errorMessage?: unknown }).errorMessage ?? "") : ""}`
      : String(error ?? "");
  const named = text.match(/FLOOD(?:_PREMIUM)?_WAIT[_ ](\d+)/i);
  if (named) return Number(named[1]);
  const waited = text.match(/A wait of (\d+) seconds is required/i);
  if (waited) return Number(waited[1]);
  return undefined;
}

function floodWaitStopError(seconds: number): Error {
  return new Error(
    `Telegram FLOOD_WAIT: wait ${seconds}s before retrying ingest`,
  );
}

function errorText(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return String(error);
}

function parseCursor(cursor: string | null | undefined): number | undefined {
  if (!cursor) return undefined;
  const id = Number(cursor);
  if (!Number.isInteger(id) || id <= 0) return undefined;
  return id;
}

async function readSourceCursor(
  db: Queryable,
  externalId: string,
): Promise<number | undefined> {
  const row = (
    await db.query(
      "select cursor from sources where kind='tg' and external_id=$1",
      [externalId],
    )
  ).rows[0] as { cursor: string | null } | undefined;
  return parseCursor(row?.cursor);
}

async function alreadyIngested(
  db: Queryable,
  externalId: string,
  postId: string,
): Promise<boolean> {
  const row = await db.query(
    `select 1 from ingested i
     join sources s on s.id = i.source_id
     where s.kind='tg' and s.external_id=$1 and i.external_post_id=$2`,
    [externalId, postId],
  );
  return Boolean(row.rowCount);
}

async function withFloodWait<T>(
  work: () => Promise<T>,
  sleep: (ms: number) => Promise<void>,
  log: TgIngestLog,
): Promise<T> {
  try {
    return await work();
  } catch (error) {
    const seconds = floodWaitSeconds(error);
    if (seconds === undefined) throw error;
    if (seconds > FLOOD_WAIT_SLEEP_MAX_SEC) throw floodWaitStopError(seconds);
    log(`Telegram FLOOD_WAIT: sleeping ${seconds}s`);
    await sleep(seconds * 1000);
    try {
      return await work();
    } catch (retryError) {
      const again = floodWaitSeconds(retryError);
      if (again !== undefined) throw floodWaitStopError(again);
      throw retryError;
    }
  }
}

async function downloadPostPhotos(
  client: TgIngestClient,
  group: TgGroupedPost,
  photoRefs: number[],
  sleep: (ms: number) => Promise<void>,
  log: TgIngestLog,
): Promise<Buffer[]> {
  const byId = new Map(group.messages.map((message) => [message.id, message]));
  const buffers: Buffer[] = [];
  for (const id of photoRefs) {
    const message = byId.get(id);
    if (!message?.hasPhoto) continue;
    try {
      buffers.push(
        await withFloodWait(() => client.downloadPhoto(message), sleep, log),
      );
    } catch (error) {
      if (floodWaitSeconds(error) !== undefined) throw error;
      if (
        error instanceof Error &&
        error.message.startsWith("Telegram FLOOD_WAIT:")
      )
        throw error;
      log(`tg photo skipped: message ${id}`, error);
    }
  }
  return buffers;
}

function emptySummary(channel: string): TgIngestSourceSummary {
  return {
    channel,
    fetched: 0,
    created: 0,
    duplicate: 0,
    skipped: 0,
    ...emptyCoverCounts(),
  };
}

export async function runTgIngest(
  db: Queryable,
  {
    config,
    authorId,
    dryRun = false,
    limitPerSource,
    client = defaultClient,
    log = defaultLog,
    sleep = defaultSleep,
    provider,
    noImages = false,
    classify,
  }: RunTgIngestOptions,
): Promise<TgIngestSummary> {
  const perSource: TgIngestSourceSummary[] = [];
  const historyLimit =
    limitPerSource !== undefined &&
    Number.isFinite(limitPerSource) &&
    limitPerSource > 0
      ? Math.floor(limitPerSource)
      : undefined;

  try {
    await client.connect(config.apiId, config.apiHash, config.session);

    for (let index = 0; index < config.channels.length; index++) {
      const channel = channelUsername(config.channels[index] ?? "");
      const summary = emptySummary(channel || config.channels[index] || "");
      if (!channel) {
        summary.error = "Channel username is required";
        perSource.push(summary);
        continue;
      }

      let sourceId: string | undefined;
      try {
        let minId: number | undefined;
        if (dryRun) {
          minId = await readSourceCursor(db, channel);
        } else {
          const source = await ensureSource(db, {
            kind: "tg",
            externalId: channel,
            title: channel,
          });
          sourceId = source.id;
          minId = parseCursor(source.cursor);
        }

        const history = await withFloodWait(
          () =>
            client.getChannelHistory(channel, {
              ...(minId !== undefined ? { minId } : {}),
              ...(historyLimit !== undefined ? { limit: historyLimit } : {}),
            }),
          sleep,
          log,
        );
        const messages =
          minId === undefined
            ? history
            : history.filter((message) => message.id > minId);
        summary.fetched = messages.length;

        const groups = groupAlbums(messages);
        for (const group of groups) {
          const normalized = normalizeTgPost(group, {
            username: channel,
            title: channel,
          });
          if (isNormalizeSkip(normalized)) {
            summary.skipped += 1;
            continue;
          }

          if (dryRun) {
            if (await alreadyIngested(db, channel, normalized.externalId))
              summary.duplicate += 1;
            else summary.created += 1;
            continue;
          }

          const classified = await classifyNormalizedPost(
            normalized,
            classify,
            log,
          );
          const buffers = await downloadPostPhotos(
            client,
            group,
            classified.photoRefs ?? [],
            sleep,
            log,
          );
          const photoAssetIds = buffers.length
            ? await saveIngestPhotos(db, buffers, {
                sourceUrl: classified.sourceUrl,
                sourceTitle: channel,
                log,
              })
            : [];
          const images = await resolveIngestImages(db, classified, {
            sourceTitle: channel,
            photoAssetIds,
            provider,
            dryRun,
            noImages,
            log,
          });
          const stored = await storeIngestedPost(db, {
            sourceId: sourceId!,
            authorId,
            post: classified,
            imageAssetIds: images.imageAssetIds,
          });
          if (stored.status === "duplicate") summary.duplicate += 1;
          else {
            summary.created += 1;
            countCover(summary, images.cover);
          }
        }

        if (!dryRun && sourceId && messages.length) {
          const cursor = String(
            messages.reduce((max, message) => Math.max(max, message.id), 0),
          );
          await updateSourceCursor(db, sourceId, cursor);
        }
      } catch (error) {
        const seconds = floodWaitSeconds(error);
        const message =
          seconds !== undefined &&
          !(
            error instanceof Error &&
            error.message.startsWith("Telegram FLOOD_WAIT:")
          )
            ? floodWaitStopError(seconds).message
            : errorText(error);
        summary.error = message;
        log(`tg ingest failed: ${channel}`, error);
        if (!dryRun && sourceId) await setSourceError(db, sourceId, message);
        perSource.push(summary);
        const stop =
          message.startsWith("Telegram FLOOD_WAIT:") || seconds !== undefined;
        if (stop) {
          for (const rest of config.channels.slice(index + 1)) {
            const skipped = emptySummary(channelUsername(rest) || rest);
            skipped.error = message;
            perSource.push(skipped);
          }
          break;
        }
        continue;
      }

      perSource.push(summary);
    }
  } finally {
    await client.disconnect();
  }

  return { perSource };
}
