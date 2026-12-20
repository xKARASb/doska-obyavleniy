import { fileName } from "../../../model";
import type { NormalizeResult, NormalizedPost } from "../types";
import type { TgChannelMessage } from "./client";

const TITLE_MAX = 100;
const DESCRIPTION_MAX = 4000;
const TAGS_MAX = 180;
const PHOTO_TEMPLATE_TEXT_MAX = 280;

/** Канал-источник: username без @ и отображаемое имя. */
export type TgChannelRef = {
  username: string;
  title: string;
};

/**
 * Логический пост канала: одно сообщение или альбом с общим groupedId.
 * photoMessageIds — id сообщений, у которых есть фото (скачивание по сообщению).
 */
export type TgGroupedPost = {
  messages: TgChannelMessage[];
  id: number;
  date: Date;
  text: string;
  photoMessageIds: number[];
  groupedId: string | null;
};

/**
 * Склеивает сообщения одного альбома (одинаковый groupedId) в один пост.
 * Сообщения без groupedId остаются отдельными постами.
 * Порядок групп — по первому появлению; внутри группы — по возрастанию id.
 */
export function groupAlbums(messages: TgChannelMessage[]): TgGroupedPost[] {
  const buckets: TgChannelMessage[][] = [];
  const albumIndex = new Map<string, number>();

  for (const message of messages) {
    const groupedId = message.groupedId;
    if (!groupedId) {
      buckets.push([message]);
      continue;
    }
    const existing = albumIndex.get(groupedId);
    if (existing === undefined) {
      albumIndex.set(groupedId, buckets.length);
      buckets.push([message]);
    } else {
      buckets[existing].push(message);
    }
  }

  return buckets.map(toGroupedPost);
}

export function normalizeTgPost(
  group: TgGroupedPost,
  channel: TgChannelRef,
): NormalizeResult {
  const username = channelUsername(channel.username);
  const firstId = group.id;
  const externalId = `${username}:${firstId}`;
  const description = clip(cleanTgText(group.text), DESCRIPTION_MAX);
  const photoRefs = [...group.photoMessageIds];

  if (!description && photoRefs.length === 0)
    return { skip: true, reason: "empty", externalId };

  const title = clip(titleFrom(description, channel.title), TITLE_MAX);
  const tags = clip(channel.title.trim(), TAGS_MAX);
  const normalized: NormalizedPost = {
    externalId,
    sourceUrl: `https://t.me/${username}/${firstId}`,
    publishedAt: group.date,
    title,
    description,
    tags,
    filename: fileName(title),
    template: suggestTemplate(photoRefs.length, description),
    category: "news",
    photoUrls: [],
    photoRefs,
  };
  return normalized;
}

function toGroupedPost(messages: TgChannelMessage[]): TgGroupedPost {
  const ordered = [...messages].sort((a, b) => a.id - b.id);
  const first = ordered[0];
  const texts: string[] = [];
  const photoMessageIds: number[] = [];
  for (const message of ordered) {
    const text = message.text.trim();
    if (text && !texts.includes(text)) texts.push(text);
    if (message.hasPhoto) photoMessageIds.push(message.id);
  }
  return {
    messages: ordered,
    id: first.id,
    date: first.date,
    text: texts.join("\n\n"),
    photoMessageIds,
    groupedId: first.groupedId,
  };
}

function channelUsername(username: string): string {
  const trimmed = username.trim().replace(/^@/, "");
  const fromUrl = trimmed.match(
    /^(?:https?:\/\/)?(?:t\.me|telegram\.me)\/(?:s\/)?([A-Za-z0-9_]+)\/?$/i,
  );
  return fromUrl ? fromUrl[1] : trimmed;
}

export function cleanTgText(text: string): string {
  return text
    .replace(/\r\n/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

function titleFrom(description: string, channelTitle: string): string {
  const firstLine =
    description
      .split("\n")
      .map((line) => line.trim())
      .find(Boolean) ?? "";
  const source = firstLine || channelTitle.trim() || "Новость";
  const sentence = source.match(/^(.+?[.!?…])(?:\s+|$)/)?.[1]?.trim();
  if (sentence && sentence.length <= TITLE_MAX) return sentence;
  return source;
}

function suggestTemplate(
  photoCount: number,
  description: string,
): NormalizedPost["template"] {
  if (photoCount === 0) return "txt";
  if (photoCount === 1 && description.length <= PHOTO_TEMPLATE_TEXT_MAX)
    return "photo";
  return "print";
}

function clip(value: string, max: number): string {
  if (value.length <= max) return value;
  return value.slice(0, max).trimEnd();
}
