import { z } from "zod";

export const VK_API_VERSION = "5.199";
export const VK_API_BASE = "https://api.vk.com/method";
export const VK_WALL_PAGE_SIZE = 100;

const RATE_LIMIT_CODES = new Set([6, 9, 29]);

export type VkFetch = (
  input: string | URL | Request,
  init?: RequestInit,
) => Promise<Response>;

export type VkClientOptions = {
  token: string;
  fetch?: VkFetch;
  apiVersion?: string;
  sleep?: (ms: number) => Promise<void>;
  maxRetries?: number;
  retryBaseMs?: number;
};

export class VkApiError extends Error {
  constructor(
    public readonly code: number,
    message: string,
    public readonly method: string,
  ) {
    super(message);
    this.name = "VkApiError";
  }
}

export class VkHttpError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly method: string,
  ) {
    super(message);
    this.name = "VkHttpError";
  }
}

export const vkPhotoSize = z.looseObject({
  type: z.string().optional(),
  url: z.string(),
  width: z.number(),
  height: z.number(),
});
export type VkPhotoSize = z.infer<typeof vkPhotoSize>;

export const vkPhoto = z.looseObject({
  id: z.number(),
  owner_id: z.number(),
  album_id: z.number().optional(),
  date: z.number().optional(),
  text: z.string().optional(),
  sizes: z.array(vkPhotoSize).optional(),
  orig_photo: vkPhotoSize.optional(),
});
export type VkPhoto = z.infer<typeof vkPhoto>;

export const vkAttachment = z.looseObject({
  type: z.string(),
  photo: vkPhoto.optional(),
});
export type VkAttachment = z.infer<typeof vkAttachment>;

export const vkWallPost = z.looseObject({
  id: z.number(),
  owner_id: z.number(),
  from_id: z.number().optional(),
  date: z.number(),
  text: z.string().optional().default(""),
  is_pinned: z.union([z.literal(0), z.literal(1)]).optional(),
  attachments: z.array(vkAttachment).optional(),
  copy_history: z.array(z.unknown()).optional(),
});
export type VkWallPost = z.infer<typeof vkWallPost>;

export const vkWallPage = z.looseObject({
  count: z.number(),
  items: z.array(vkWallPost),
});
export type VkWallPage = z.infer<typeof vkWallPage>;

export const vkGroup = z.looseObject({
  id: z.number(),
  name: z.string(),
  screen_name: z.string(),
  is_closed: z.number().optional(),
  type: z.string().optional(),
  photo_50: z.string().optional(),
  photo_100: z.string().optional(),
  photo_200: z.string().optional(),
});
export type VkGroup = z.infer<typeof vkGroup>;

const vkErrorBody = z.looseObject({
  error_code: z.number(),
  error_msg: z.string(),
});

const vkEnvelope = z.looseObject({
  response: z.unknown().optional(),
  error: vkErrorBody.optional(),
});

const groupsObject = z.looseObject({
  groups: z.array(vkGroup),
});

export type WallTarget = {
  ownerId?: number | string;
  domain?: string;
};

export type WallGetParams = WallTarget & {
  offset?: number;
  count?: number;
  filter?: string;
};

export type WallCollectParams = WallTarget & {
  offset?: number;
  count?: number;
  since?: number;
  maxPages?: number;
  filter?: string;
};

export type VkClient = {
  wallGet(params: WallGetParams): Promise<VkWallPage>;
  wallCollect(params: WallCollectParams): Promise<VkWallPost[]>;
  groupsGetById(groupId: string | number): Promise<VkGroup>;
};

const defaultSleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

function requireTarget(target: WallTarget) {
  const ownerId =
    target.ownerId === undefined || target.ownerId === ""
      ? undefined
      : String(target.ownerId);
  const domain = target.domain?.trim() || undefined;
  if (!ownerId && !domain)
    throw new Error("VK wall.get requires ownerId or domain");
  return { ownerId, domain };
}

function parseGroups(response: unknown): VkGroup[] {
  if (Array.isArray(response)) return z.array(vkGroup).parse(response);
  return groupsObject.parse(response).groups;
}

export function createVkClient(options: VkClientOptions): VkClient {
  const token = options.token.trim();
  if (!token) throw new Error("VK token is required");
  const fetchFn = options.fetch ?? globalThis.fetch;
  const apiVersion = options.apiVersion ?? VK_API_VERSION;
  const sleep = options.sleep ?? defaultSleep;
  const maxRetries = options.maxRetries ?? 4;
  const retryBaseMs = options.retryBaseMs ?? 400;

  async function call(method: string, params: Record<string, string>) {
    let attempt = 0;
    for (;;) {
      const body = new URLSearchParams({
        ...params,
        access_token: token,
        v: apiVersion,
      });
      const res = await fetchFn(`${VK_API_BASE}/${method}`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body,
      });
      if (res.status === 429 || res.status >= 500) {
        if (attempt >= maxRetries)
          throw new VkHttpError(
            res.status,
            `VK HTTP ${res.status} for ${method}`,
            method,
          );
        await sleep(retryBaseMs * 2 ** attempt);
        attempt += 1;
        continue;
      }
      if (!res.ok)
        throw new VkHttpError(
          res.status,
          `VK HTTP ${res.status} for ${method}`,
          method,
        );
      const json: unknown = await res.json();
      const envelope = vkEnvelope.parse(json);
      if (envelope.error) {
        const { error_code: code, error_msg: message } = envelope.error;
        if (RATE_LIMIT_CODES.has(code) && attempt < maxRetries) {
          await sleep(retryBaseMs * 2 ** attempt);
          attempt += 1;
          continue;
        }
        throw new VkApiError(code, message, method);
      }
      if (envelope.response === undefined)
        throw new VkApiError(0, `VK ${method} returned no response`, method);
      return envelope.response;
    }
  }

  async function wallGet(params: WallGetParams): Promise<VkWallPage> {
    const { ownerId, domain } = requireTarget(params);
    const query: Record<string, string> = {
      offset: String(params.offset ?? 0),
      count: String(params.count ?? VK_WALL_PAGE_SIZE),
      filter: params.filter ?? "owner",
    };
    if (ownerId) query.owner_id = ownerId;
    if (domain) query.domain = domain;
    return vkWallPage.parse(await call("wall.get", query));
  }

  async function wallCollect(params: WallCollectParams): Promise<VkWallPost[]> {
    const pageSize = Math.min(params.count ?? VK_WALL_PAGE_SIZE, 100);
    const maxPages = params.maxPages ?? Number.POSITIVE_INFINITY;
    const since = params.since;
    const posts: VkWallPost[] = [];
    let offset = params.offset ?? 0;
    for (let page = 0; page < maxPages; page++) {
      const result = await wallGet({
        ownerId: params.ownerId,
        domain: params.domain,
        offset,
        count: pageSize,
        filter: params.filter,
      });
      if (!result.items.length) break;
      let reachedSince = false;
      for (const item of result.items) {
        const pinned = item.is_pinned === 1;
        if (since !== undefined && item.date < since) {
          if (!pinned) {
            reachedSince = true;
            break;
          }
          continue;
        }
        posts.push(item);
      }
      offset += result.items.length;
      if (reachedSince || offset >= result.count) break;
    }
    return posts;
  }

  async function groupsGetById(groupId: string | number): Promise<VkGroup> {
    const id = String(groupId).trim();
    if (!id) throw new Error("VK groups.getById requires groupId");
    const groups = parseGroups(await call("groups.getById", { group_ids: id }));
    const group = groups[0];
    if (!group)
      throw new VkApiError(100, `VK group not found: ${id}`, "groups.getById");
    return group;
  }

  return { wallGet, wallCollect, groupsGetById };
}
