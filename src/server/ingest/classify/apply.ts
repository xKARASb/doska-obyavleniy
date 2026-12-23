import { fileName } from "../../../model";
import type { NormalizedPost } from "../types";
import type { ClassifyProvider, ClassifyResult } from "./provider";

export type ClassifyLog = (message: string, error?: unknown) => void;

export function photoCountOf(post: NormalizedPost): number {
  return post.photoUrls.length || post.photoRefs?.length || 0;
}

export function descriptionFromLines(
  template: NormalizedPost["template"],
  lines: string[] | undefined,
  description: string,
): string {
  if (!lines?.length) return description;
  if (template === "pro" || template === "lots" || template === "course")
    return lines.join("\n").slice(0, 4000);
  return description;
}

export function applyClassifyResult(
  post: NormalizedPost,
  result: ClassifyResult,
): NormalizedPost {
  const title = result.title.trim().slice(0, 100) || post.title;
  const price =
    result.price && result.price.trim() ? Number(result.price) : post.price;
  return {
    ...post,
    template: result.template,
    title,
    filename: fileName(title),
    description: descriptionFromLines(
      result.template,
      result.lines,
      post.description,
    ),
    ...(result.accent ? { accent: result.accent } : {}),
    ...(price != null && Number.isFinite(price) ? { price } : {}),
    ...(result.lines?.length ? { lines: result.lines } : {}),
  };
}

export async function classifyNormalizedPost(
  post: NormalizedPost,
  provider: ClassifyProvider | null | undefined,
  log?: ClassifyLog,
): Promise<NormalizedPost> {
  if (!provider || provider.name === "none") return post;
  try {
    const result = await provider.classify({
      title: post.title,
      description: post.description,
      photoCount: photoCountOf(post),
    });
    if (!result) {
      log?.(`classify skipped: ${post.externalId}`);
      return post;
    }
    return applyClassifyResult(post, result);
  } catch (error) {
    log?.(`classify failed: ${post.externalId}`, error);
    return post;
  }
}
