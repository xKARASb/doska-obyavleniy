import { z } from "zod";

export type EnvSource = Record<string, string | undefined>;

export type VkConfig = {
  token: string;
  groupIds: string[];
};

export type TgConfig = {
  apiId: number;
  apiHash: string;
  session: string;
  channels: string[];
};

export type ImageConfig = {
  provider: string;
  apiKey?: string;
  model?: string;
};

export type ClassifyConfig = {
  provider: string;
  apiKey?: string;
  model?: string;
  baseUrl?: string;
};

export type IngestConfig = {
  vk?: VkConfig;
  tg?: TgConfig;
  images?: ImageConfig;
  classify?: ClassifyConfig;
  authorId?: string;
};

const blankToUndefined = (value: unknown) => {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed === "" ? undefined : trimmed;
};

const optionalText = z.preprocess(blankToUndefined, z.string().optional());

const optionalCsv = z.preprocess(
  (value) => {
    if (typeof value !== "string") return undefined;
    const items = value
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);
    return items.length ? items : undefined;
  },
  z.array(z.string().min(1)).optional(),
);

const optionalApiId = z.preprocess(
  blankToUndefined,
  z
    .string()
    .regex(/^[1-9]\d*$/, "TG_API_ID must be a positive integer")
    .transform(Number)
    .optional(),
);

const optionalUuid = z.preprocess(blankToUndefined, z.uuid().optional());

const ingestEnv = z.object({
  VK_TOKEN: optionalText,
  VK_GROUP_IDS: optionalCsv,
  TG_API_ID: optionalApiId,
  TG_API_HASH: optionalText,
  TG_SESSION: optionalText,
  TG_CHANNELS: optionalCsv,
  INGEST_AUTHOR_ID: optionalUuid,
  IMAGE_PROVIDER: optionalText,
  IMAGE_API_KEY: optionalText,
  IMAGE_MODEL: optionalText,
  CLASSIFY_PROVIDER: optionalText,
  CLASSIFY_API_KEY: optionalText,
  CLASSIFY_MODEL: optionalText,
  CLASSIFY_BASE_URL: optionalText,
});

export function loadIngestConfig(env: EnvSource = process.env): IngestConfig {
  const parsed = ingestEnv.parse({
    VK_TOKEN: env.VK_TOKEN,
    VK_GROUP_IDS: env.VK_GROUP_IDS,
    TG_API_ID: env.TG_API_ID,
    TG_API_HASH: env.TG_API_HASH,
    TG_SESSION: env.TG_SESSION,
    TG_CHANNELS: env.TG_CHANNELS,
    INGEST_AUTHOR_ID: env.INGEST_AUTHOR_ID,
    IMAGE_PROVIDER: env.IMAGE_PROVIDER,
    IMAGE_API_KEY: env.IMAGE_API_KEY,
    IMAGE_MODEL: env.IMAGE_MODEL,
    CLASSIFY_PROVIDER: env.CLASSIFY_PROVIDER,
    CLASSIFY_API_KEY: env.CLASSIFY_API_KEY,
    CLASSIFY_MODEL: env.CLASSIFY_MODEL,
    CLASSIFY_BASE_URL: env.CLASSIFY_BASE_URL,
  });
  const config: IngestConfig = {};
  if (parsed.VK_TOKEN && parsed.VK_GROUP_IDS)
    config.vk = { token: parsed.VK_TOKEN, groupIds: parsed.VK_GROUP_IDS };
  if (
    parsed.TG_API_ID &&
    parsed.TG_API_HASH &&
    parsed.TG_SESSION &&
    parsed.TG_CHANNELS
  )
    config.tg = {
      apiId: parsed.TG_API_ID,
      apiHash: parsed.TG_API_HASH,
      session: parsed.TG_SESSION,
      channels: parsed.TG_CHANNELS,
    };
  if (parsed.INGEST_AUTHOR_ID) config.authorId = parsed.INGEST_AUTHOR_ID;
  if (parsed.IMAGE_PROVIDER && parsed.IMAGE_PROVIDER !== "none") {
    config.images = { provider: parsed.IMAGE_PROVIDER };
    if (parsed.IMAGE_API_KEY) config.images.apiKey = parsed.IMAGE_API_KEY;
    if (parsed.IMAGE_MODEL) config.images.model = parsed.IMAGE_MODEL;
  }
  if (parsed.CLASSIFY_PROVIDER && parsed.CLASSIFY_PROVIDER !== "none") {
    config.classify = { provider: parsed.CLASSIFY_PROVIDER };
    if (parsed.CLASSIFY_API_KEY)
      config.classify.apiKey = parsed.CLASSIFY_API_KEY;
    if (parsed.CLASSIFY_MODEL) config.classify.model = parsed.CLASSIFY_MODEL;
    if (parsed.CLASSIFY_BASE_URL)
      config.classify.baseUrl = parsed.CLASSIFY_BASE_URL;
  }
  return config;
}

export function requireVkConfig(
  config: IngestConfig = loadIngestConfig(),
): VkConfig {
  if (!config.vk)
    throw new Error(
      "VK ingest is not configured: set VK_TOKEN and VK_GROUP_IDS",
    );
  return config.vk;
}

export function requireTgConfig(
  config: IngestConfig = loadIngestConfig(),
): TgConfig {
  if (!config.tg)
    throw new Error(
      "Telegram ingest is not configured: set TG_API_ID, TG_API_HASH, TG_SESSION and TG_CHANNELS",
    );
  return config.tg;
}

export function requireIngestAuthorId(
  config: IngestConfig = loadIngestConfig(),
): string {
  if (!config.authorId)
    throw new Error("Ingest author is not configured: set INGEST_AUTHOR_ID");
  return config.authorId;
}

export function requireImageConfig(
  config: IngestConfig = loadIngestConfig(),
): ImageConfig {
  if (!config.images)
    throw new Error(
      "Image generation is not configured: set IMAGE_PROVIDER (and IMAGE_API_KEY when the provider needs it)",
    );
  return config.images;
}
