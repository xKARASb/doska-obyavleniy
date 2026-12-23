/**
 * CLI ingest VK / Telegram.
 *
 *   npm run ingest -- vk [--dry-run] [--limit N] [--only GROUP] [--no-images] [--no-classify]
 *   npm run ingest -- tg [--dry-run] [--limit N] [--only CHANNEL] [--no-images] [--no-classify]
 *   npm run ingest -- all [--dry-run] [--limit N] [--only GROUP|CHANNEL] [--no-images] [--no-classify]
 */
import { Client } from "pg";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { createNewsImageProvider } from "../src/server/images/news";
import type { ImageProvider } from "../src/server/images/provider";
import {
  createClassifyProvider,
  type ClassifyProvider,
} from "../src/server/ingest/classify/provider";
import {
  loadIngestConfig,
  requireIngestAuthorId,
  requireTgConfig,
  requireVkConfig,
  type IngestConfig,
  type TgConfig,
  type VkConfig,
} from "../src/server/ingest/config";
import { runTgIngest, channelUsername } from "../src/server/ingest/tg/run";
import { runVkIngest } from "../src/server/ingest/vk/run";

export const INGEST_USAGE =
  "Usage: ingest <vk|tg|all> [--dry-run] [--limit N] [--only <groupId|channel>] [--no-images] [--no-classify]";

export type IngestCommand = "vk" | "tg" | "all";

export type IngestArgs = {
  command: IngestCommand;
  dryRun: boolean;
  noImages: boolean;
  noClassify: boolean;
  limit?: number;
  only?: string;
};

export type IngestSummaryRow = {
  kind: "vk" | "tg";
  source: string;
  fetched: number;
  created: number;
  duplicate: number;
  skipped: number;
  generated: number;
  library: number;
  error: string;
};

const COMMANDS = new Set<IngestCommand>(["vk", "tg", "all"]);

function takeValue(
  argv: string[],
  index: number,
  flag: string,
  inline: string | undefined,
  allowDash = false,
): { value: string; next: number } {
  if (inline !== undefined) {
    if (!inline) throw new Error(`${flag} requires a value`);
    return { value: inline, next: index };
  }
  const value = argv[index + 1];
  if (!value || (!allowDash && value.startsWith("-")))
    throw new Error(`${flag} requires a value`);
  if (
    allowDash &&
    (value === "--dry-run" ||
      value === "--limit" ||
      value.startsWith("--limit=") ||
      value === "--only" ||
      value.startsWith("--only=") ||
      value === "--no-images" ||
      value === "--no-classify")
  )
    throw new Error(`${flag} requires a value`);
  return { value, next: index + 1 };
}

function parseLimit(raw: string): number {
  if (!/^[1-9]\d*$/.test(raw))
    throw new Error("--limit must be a positive integer");
  return Number(raw);
}

export function parseIngestArgs(argv: string[]): IngestArgs {
  if (!argv.length) throw new Error(INGEST_USAGE);
  const command = argv[0];
  if (!COMMANDS.has(command as IngestCommand))
    throw new Error(`Unknown ingest command: ${command}. Use vk, tg or all`);
  const args: IngestArgs = {
    command: command as IngestCommand,
    dryRun: false,
    noImages: false,
    noClassify: false,
  };
  for (let i = 1; i < argv.length; i++) {
    const token = argv[i] ?? "";
    if (token === "--dry-run") {
      if (args.dryRun) throw new Error("Duplicate flag: --dry-run");
      args.dryRun = true;
      continue;
    }
    if (token === "--no-images") {
      if (args.noImages) throw new Error("Duplicate flag: --no-images");
      args.noImages = true;
      continue;
    }
    if (token === "--no-classify") {
      if (args.noClassify) throw new Error("Duplicate flag: --no-classify");
      args.noClassify = true;
      continue;
    }
    if (token === "--limit" || token.startsWith("--limit=")) {
      if (args.limit !== undefined) throw new Error("Duplicate flag: --limit");
      const inline = token.startsWith("--limit=")
        ? token.slice("--limit=".length)
        : undefined;
      const taken = takeValue(argv, i, "--limit", inline);
      args.limit = parseLimit(taken.value);
      i = taken.next;
      continue;
    }
    if (token === "--only" || token.startsWith("--only=")) {
      if (args.only !== undefined) throw new Error("Duplicate flag: --only");
      const inline = token.startsWith("--only=")
        ? token.slice("--only=".length)
        : undefined;
      const taken = takeValue(argv, i, "--only", inline, true);
      args.only = taken.value.trim();
      if (!args.only) throw new Error("--only requires a value");
      i = taken.next;
      continue;
    }
    if (token.startsWith("-")) throw new Error(`Unknown flag: ${token}`);
    throw new Error(`Unexpected argument: ${token}`);
  }
  return args;
}

function sameVkGroup(configured: string, only: string): boolean {
  return configured.trim() === only.trim();
}

function sameTgChannel(configured: string, only: string): boolean {
  return (
    channelUsername(configured).toLowerCase() ===
    channelUsername(only).toLowerCase()
  );
}

export function restrictVkConfig(config: VkConfig, only?: string): VkConfig {
  if (!only) return config;
  const groupIds = config.groupIds.filter((id) => sameVkGroup(id, only));
  if (!groupIds.length) throw new Error(`No VK group matches --only ${only}`);
  return { ...config, groupIds };
}

export function restrictTgConfig(config: TgConfig, only?: string): TgConfig {
  if (!only) return config;
  const channels = config.channels.filter((id) => sameTgChannel(id, only));
  if (!channels.length)
    throw new Error(`No Telegram channel matches --only ${only}`);
  return { ...config, channels };
}

function vkMatches(config: VkConfig, only: string): boolean {
  return config.groupIds.some((id) => sameVkGroup(id, only));
}

function tgMatches(config: TgConfig, only: string): boolean {
  return config.channels.some((id) => sameTgChannel(id, only));
}

function printSummary(rows: IngestSummaryRow[]) {
  if (!rows.length) {
    console.log("Нет источников для отчёта.");
    return;
  }
  console.table(
    rows.map((row) => ({
      kind: row.kind,
      source: row.source,
      fetched: row.fetched,
      created: row.created,
      duplicate: row.duplicate,
      skipped: row.skipped,
      generated: row.generated,
      library: row.library,
      error: row.error,
    })),
  );
}

export function ingestImageProviderLabel(
  provider: ImageProvider | null,
  noImages: boolean,
): string {
  if (noImages) return "off";
  return provider?.name?.trim() || "library only";
}

export function createIngestImageProvider(
  config: IngestConfig,
  noImages: boolean,
): ImageProvider | null {
  if (noImages) return null;
  return createNewsImageProvider(config.images);
}

export function ingestClassifyProviderLabel(
  provider: ClassifyProvider | null,
  noClassify: boolean,
): string {
  if (noClassify) return "off";
  return provider?.name?.trim() || "none";
}

export function createIngestClassifyProvider(
  config: IngestConfig,
  noClassify: boolean,
): ClassifyProvider | null {
  if (noClassify) return null;
  return createClassifyProvider(config.classify);
}

function logIngest(message: string, error?: unknown) {
  if (error !== undefined) console.error(message, error);
  else console.error(message);
}

async function runVk(
  db: Client,
  config: IngestConfig,
  authorId: string,
  args: IngestArgs,
  provider: ImageProvider | null,
  classify: ClassifyProvider | null,
): Promise<IngestSummaryRow[]> {
  const vk = restrictVkConfig(requireVkConfig(config), args.only);
  const summary = await runVkIngest(db, {
    config: vk,
    authorId,
    dryRun: args.dryRun,
    limitPerSource: args.limit,
    log: logIngest,
    provider,
    noImages: args.noImages,
    classify,
  });
  return summary.perSource.map((row) => ({
    kind: "vk" as const,
    source: row.groupId,
    fetched: row.fetched,
    created: row.created,
    duplicate: row.duplicate,
    skipped: row.skipped,
    generated: row.generated,
    library: row.library,
    error: row.error ?? "",
  }));
}

async function runTg(
  db: Client,
  config: IngestConfig,
  authorId: string,
  args: IngestArgs,
  provider: ImageProvider | null,
  classify: ClassifyProvider | null,
): Promise<IngestSummaryRow[]> {
  const tg = restrictTgConfig(requireTgConfig(config), args.only);
  const summary = await runTgIngest(db, {
    config: tg,
    authorId,
    dryRun: args.dryRun,
    limitPerSource: args.limit,
    log: logIngest,
    provider,
    noImages: args.noImages,
    classify,
  });
  return summary.perSource.map((row) => ({
    kind: "tg" as const,
    source: row.channel,
    fetched: row.fetched,
    created: row.created,
    duplicate: row.duplicate,
    skipped: row.skipped,
    generated: row.generated,
    library: row.library,
    error: row.error ?? "",
  }));
}

export async function runIngestCli(
  db: Client,
  args: IngestArgs,
  config: IngestConfig = loadIngestConfig(),
): Promise<IngestSummaryRow[]> {
  const authorId = requireIngestAuthorId(config);
  const provider = createIngestImageProvider(config, args.noImages);
  const classify = createIngestClassifyProvider(config, args.noClassify);
  console.log(
    `Image provider: ${ingestImageProviderLabel(provider, args.noImages)}`,
  );
  console.log(
    `Classify provider: ${ingestClassifyProviderLabel(classify, args.noClassify)}`,
  );
  const rows: IngestSummaryRow[] = [];

  if (args.command === "vk") {
    rows.push(...(await runVk(db, config, authorId, args, provider, classify)));
    return rows;
  }
  if (args.command === "tg") {
    rows.push(...(await runTg(db, config, authorId, args, provider, classify)));
    return rows;
  }

  const only = args.only;
  const runVkSection = Boolean(
    config.vk && (!only || vkMatches(config.vk, only)),
  );
  const runTgSection = Boolean(
    config.tg && (!only || tgMatches(config.tg, only)),
  );

  if (only && !runVkSection && !runTgSection)
    throw new Error(`No configured source matches --only ${only}`);

  if (runVkSection)
    rows.push(...(await runVk(db, config, authorId, args, provider, classify)));
  else if (!config.vk)
    console.log("VK ingest skipped: set VK_TOKEN and VK_GROUP_IDS");
  else console.log(`VK ingest skipped: no group matches --only ${only}`);

  if (runTgSection)
    rows.push(...(await runTg(db, config, authorId, args, provider, classify)));
  else if (!config.tg)
    console.log(
      "Telegram ingest skipped: set TG_API_ID, TG_API_HASH, TG_SESSION and TG_CHANNELS",
    );
  else
    console.log(`Telegram ingest skipped: no channel matches --only ${only}`);

  if (!rows.length)
    throw new Error(
      "Ingest is not configured: set VK_TOKEN and VK_GROUP_IDS and/or TG_API_ID, TG_API_HASH, TG_SESSION and TG_CHANNELS",
    );
  return rows;
}

async function main() {
  if (existsSync(".env.local")) process.loadEnvFile(".env.local");
  let args: IngestArgs;
  try {
    args = parseIngestArgs(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
    return;
  }
  if (!process.env.OWNER_URL) throw Error("OWNER_URL missing");
  const c = new Client({ connectionString: process.env.OWNER_URL });
  await c.connect();
  try {
    const rows = await runIngestCli(c, args);
    printSummary(rows);
    if (rows.some((row) => row.error)) process.exitCode = 1;
  } finally {
    await c.end();
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
)
  await main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
