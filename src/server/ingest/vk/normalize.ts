import { fileName } from "../../../model";
import type { NormalizeResult, NormalizedPost } from "../types";
import {
  vkWallPost,
  type VkAttachment,
  type VkGroup,
  type VkPhoto,
  type VkPhotoSize,
  type VkWallPost,
} from "./client";

const TITLE_MAX = 100;
const DESCRIPTION_MAX = 4000;
const TAGS_MAX = 180;
const PHOTO_TEMPLATE_TEXT_MAX = 280;

const VK_MARKUP = /\[(?:id|club|public|event)-?\d+\|([^\]]+)\]/gi;
const VK_BARE_MENTION = /\[(?:id|club|public|event)-?\d+\]/gi;

type VkWallPostInput = VkWallPost & {
  marked_as_ads?: number | boolean;
};

export function normalizeVkPost(
  post: VkWallPost,
  group: Pick<VkGroup, "name">,
): NormalizeResult {
  const input = post as VkWallPostInput;
  const original = originalPost(input);
  const externalId = `${input.owner_id}_${input.id}`;

  if (isAd(input) || (original && isAd(original)))
    return { skip: true, reason: "ads", externalId };

  const rawText = resolveText(input, original);
  const description = clip(cleanVkText(rawText), DESCRIPTION_MAX);
  const photoUrls = collectPhotoUrls(input, original);

  if (!description && photoUrls.length === 0)
    return { skip: true, reason: "empty", externalId };

  const title = clip(titleFrom(description, group.name), TITLE_MAX);
  const tags = clip(group.name.trim(), TAGS_MAX);
  const normalized: NormalizedPost = {
    externalId,
    sourceUrl: `https://vk.com/wall${input.owner_id}_${input.id}`,
    publishedAt: new Date(input.date * 1000),
    title,
    description,
    tags,
    filename: fileName(title),
    template: suggestTemplate(photoUrls.length, description),
    category: "news",
    photoUrls,
  };
  return normalized;
}

function isAd(post: VkWallPostInput): boolean {
  return post.marked_as_ads === 1 || post.marked_as_ads === true;
}

function originalPost(post: VkWallPostInput): VkWallPostInput | undefined {
  const history = post.copy_history;
  if (!history?.length) return undefined;
  const parsed = vkWallPost.safeParse(history[0]);
  if (!parsed.success) return undefined;
  return parsed.data as VkWallPostInput;
}

function resolveText(
  post: VkWallPostInput,
  original: VkWallPostInput | undefined,
): string {
  const own = post.text?.trim() ?? "";
  const copied = original?.text?.trim() ?? "";
  if (!original) return own;
  if (own && copied && own !== copied) return `${own}\n\n${copied}`;
  return copied || own;
}

export function cleanVkText(text: string): string {
  return text
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(VK_MARKUP, "$1")
    .replace(VK_BARE_MENTION, "")
    .replace(/\r\n/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

function titleFrom(description: string, groupName: string): string {
  const firstLine =
    description
      .split("\n")
      .map((line) => line.trim())
      .find(Boolean) ?? "";
  const source = firstLine || groupName.trim() || "Новость";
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

function collectPhotoUrls(
  post: VkWallPostInput,
  original: VkWallPostInput | undefined,
): string[] {
  const own = photoUrlsFrom(post.attachments);
  if (own.length) return own;
  return photoUrlsFrom(original?.attachments);
}

function photoUrlsFrom(attachments: VkAttachment[] | undefined): string[] {
  if (!attachments?.length) return [];
  const urls: string[] = [];
  for (const attachment of attachments) {
    if (attachment.type !== "photo" || !attachment.photo) continue;
    const url = largestPhotoUrl(attachment.photo);
    if (url) urls.push(url);
  }
  return urls;
}

function largestPhotoUrl(photo: VkPhoto): string | undefined {
  const candidates: VkPhotoSize[] = [...(photo.sizes ?? [])];
  if (photo.orig_photo) candidates.push(photo.orig_photo);
  let best: VkPhotoSize | undefined;
  for (const size of candidates) {
    if (!size.url) continue;
    if (!best || area(size) > area(best)) best = size;
  }
  return best?.url;
}

function area(size: VkPhotoSize): number {
  return Math.max(0, size.width) * Math.max(0, size.height);
}

function clip(value: string, max: number): string {
  if (value.length <= max) return value;
  return value.slice(0, max).trimEnd();
}
