import {
  ImageProviderError,
  type ImageGenerateInput,
  type ImageProvider,
  type ImageProviderConfig,
} from "../provider";

export const REPLICATE_API_BASE = "https://api.replicate.com/v1";
export const DEFAULT_REPLICATE_MODEL = "black-forest-labs/flux-schnell";
export const DEFAULT_REPLICATE_TIMEOUT_MS = 90_000;
export const DEFAULT_REPLICATE_POLL_MS = 1_000;
export const DEFAULT_REPLICATE_SIZE = 1024;
export const DEFAULT_REPLICATE_MAX_BYTES = 20 * 1024 * 1024;

const VERSION_ID = /^[0-9a-f]{64}$/i;
const TERMINAL_OK = "succeeded";
const TERMINAL_FAIL = new Set(["failed", "canceled"]);
const PENDING = new Set(["starting", "processing"]);

export type ReplicateFetch = (
  input: string | URL | Request,
  init?: RequestInit,
) => Promise<Response>;

export type ReplicateProviderOptions = {
  fetch?: ReplicateFetch;
  timeoutMs?: number;
  pollIntervalMs?: number;
  maxBytes?: number;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
};

type Prediction = {
  id?: string;
  status?: string;
  error?: unknown;
  output?: unknown;
  urls?: { get?: string };
};

const defaultSleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

function fail(message: string): never {
  throw new ImageProviderError(message);
}

function resolveTimeoutMs(timeoutMs: number | undefined): number {
  if (timeoutMs === undefined) return DEFAULT_REPLICATE_TIMEOUT_MS;
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0)
    fail("Replicate timeoutMs must be a positive number");
  return timeoutMs;
}

function resolvePollMs(pollIntervalMs: number | undefined): number {
  if (pollIntervalMs === undefined) return DEFAULT_REPLICATE_POLL_MS;
  if (!Number.isFinite(pollIntervalMs) || pollIntervalMs < 0)
    fail("Replicate pollIntervalMs must be a non-negative number");
  return pollIntervalMs;
}

function resolveMaxBytes(maxBytes: number | undefined): number {
  if (maxBytes === undefined) return DEFAULT_REPLICATE_MAX_BYTES;
  if (!Number.isFinite(maxBytes) || maxBytes <= 0)
    fail("Replicate maxBytes must be a positive number");
  return maxBytes;
}

function modelName(model: string): string {
  return model.split(":")[0]?.trim() || model;
}

/** FLUX endpoints reject unknown fields; SD/SDXL accept negative_prompt. */
export function replicateSupportsNegativePrompt(model: string): boolean {
  const name = modelName(model).toLowerCase();
  if (!name || VERSION_ID.test(name)) return false;
  if (name.includes("flux")) return false;
  return true;
}

function usesAspectRatio(model: string): boolean {
  return modelName(model).toLowerCase().includes("flux");
}

export function parseSquareSize(size: string | undefined): number {
  if (!size?.trim()) return DEFAULT_REPLICATE_SIZE;
  const match = size.trim().match(/^(\d+)\s*[x×]\s*(\d+)$/i);
  if (match) {
    const width = Number(match[1]);
    const height = Number(match[2]);
    if (width > 0 && height > 0) return Math.max(width, height);
  }
  const side = Number(size.trim());
  if (Number.isFinite(side) && side > 0) return Math.round(side);
  return DEFAULT_REPLICATE_SIZE;
}

export function buildReplicateInput(
  model: string,
  input: ImageGenerateInput,
): Record<string, unknown> {
  const prompt = input.prompt.trim();
  if (!prompt) fail("Replicate image prompt is empty");
  const payload: Record<string, unknown> = { prompt };
  if (usesAspectRatio(model)) payload.aspect_ratio = "1:1";
  else {
    const side = parseSquareSize(input.size);
    payload.width = side;
    payload.height = side;
  }
  const negative = input.negativePrompt?.trim();
  if (negative && replicateSupportsNegativePrompt(model))
    payload.negative_prompt = negative;
  return payload;
}

export function replicateCreateRequest(model: string): {
  url: string;
  body: (input: Record<string, unknown>) => Record<string, unknown>;
} {
  const trimmed = model.trim();
  if (!trimmed) fail("Replicate model is empty");
  if (VERSION_ID.test(trimmed)) {
    return {
      url: `${REPLICATE_API_BASE}/predictions`,
      body: (input) => ({ version: trimmed, input }),
    };
  }
  const colon = trimmed.lastIndexOf(":");
  if (colon > 0) {
    const version = trimmed.slice(colon + 1).trim();
    if (VERSION_ID.test(version)) {
      return {
        url: `${REPLICATE_API_BASE}/predictions`,
        body: (input) => ({ version, input }),
      };
    }
  }
  if (!trimmed.includes("/"))
    fail(`Replicate model must be owner/name or a version id: ${trimmed}`);
  return {
    url: `${REPLICATE_API_BASE}/models/${trimmed}/predictions`,
    body: (input) => ({ input }),
  };
}

function errorDetail(body: unknown): string {
  if (!body || typeof body !== "object") return "";
  const record = body as Record<string, unknown>;
  for (const key of ["detail", "error", "title", "message"]) {
    const value = record[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return "";
}

async function readJson(res: Response): Promise<unknown> {
  const text = await res.text();
  if (!text) return undefined;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    fail(`Replicate returned invalid JSON (HTTP ${res.status})`);
  }
}

function asPrediction(body: unknown): Prediction {
  if (!body || typeof body !== "object")
    fail("Replicate prediction response is empty");
  return body as Prediction;
}

function outputUrl(output: unknown): string {
  if (typeof output === "string" && output.trim()) return output.trim();
  if (Array.isArray(output)) {
    for (const item of output) {
      if (typeof item === "string" && item.trim()) return item.trim();
      if (item && typeof item === "object" && "url" in item) {
        const url = (item as { url?: unknown }).url;
        if (typeof url === "string" && url.trim()) return url.trim();
      }
    }
  }
  fail("Replicate prediction returned no image URL");
}

function predictionGetUrl(prediction: Prediction): string {
  const fromApi = prediction.urls?.get?.trim();
  if (fromApi) return fromApi;
  const id = prediction.id?.trim();
  if (!id) fail("Replicate prediction is missing id");
  return `${REPLICATE_API_BASE}/predictions/${id}`;
}

function remainingMs(deadline: number, now: () => number): number {
  return deadline - now();
}

function assertTime(deadline: number, now: () => number): number {
  const left = remainingMs(deadline, now);
  if (left <= 0) fail("Replicate image generation timed out");
  return left;
}

function isAbort(error: unknown): boolean {
  return (
    (error instanceof Error && error.name === "AbortError") ||
    (typeof error === "object" &&
      error !== null &&
      "name" in error &&
      (error as { name: string }).name === "AbortError")
  );
}

async function replicateFetch(
  fetchFn: ReplicateFetch,
  url: string,
  init: RequestInit,
  deadline: number,
  now: () => number,
): Promise<Response> {
  const timeout = assertTime(deadline, now);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    return await fetchFn(url, { ...init, signal: controller.signal });
  } catch (error) {
    if (controller.signal.aborted || isAbort(error))
      fail("Replicate image generation timed out");
    const message = error instanceof Error ? error.message : String(error);
    fail(`Replicate request failed: ${message}`);
  } finally {
    clearTimeout(timer);
  }
}

async function readPrediction(
  res: Response,
  action: string,
): Promise<Prediction> {
  const body = await readJson(res);
  if (!res.ok) {
    const detail = errorDetail(body);
    fail(
      detail
        ? `Replicate ${action} failed: HTTP ${res.status}: ${detail}`
        : `Replicate ${action} failed: HTTP ${res.status}`,
    );
  }
  return asPrediction(body);
}

function replicateAuthHeaders(apiKey: string): Record<string, string> {
  return {
    Authorization: `Bearer ${apiKey}`,
    Accept: "application/json",
  };
}

function shouldSendAuth(url: string): boolean {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return (
      host === "api.replicate.com" ||
      host === "replicate.com" ||
      host === "replicate.delivery" ||
      host.endsWith(".replicate.com") ||
      host.endsWith(".replicate.delivery")
    );
  } catch {
    return false;
  }
}

async function downloadOutput(
  fetchFn: ReplicateFetch,
  url: string,
  apiKey: string,
  maxBytes: number,
  deadline: number,
  now: () => number,
): Promise<Buffer> {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    fail(`Replicate output URL is invalid: ${url}`);
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:")
    fail(`Replicate output URL is invalid: ${url}`);

  const headers: Record<string, string> = { Accept: "image/*,*/*" };
  if (shouldSendAuth(url)) headers.Authorization = `Bearer ${apiKey}`;

  const res = await replicateFetch(
    fetchFn,
    url,
    { method: "GET", headers, redirect: "follow" },
    deadline,
    now,
  );
  if (!res.ok) fail(`Replicate image download failed: HTTP ${res.status}`);
  const declared = Number(res.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes)
    fail("Replicate image is too large");
  const data = Buffer.from(await res.arrayBuffer());
  if (!data.length) fail("Replicate image download returned empty body");
  if (data.length > maxBytes) fail("Replicate image is too large");
  return data;
}

export function createReplicateProvider(
  config: ImageProviderConfig,
  options: ReplicateProviderOptions = {},
): ImageProvider {
  const apiKey = config.apiKey?.trim() ?? "";
  if (!apiKey) fail("Replicate image provider requires IMAGE_API_KEY");
  const model = config.model?.trim() || DEFAULT_REPLICATE_MODEL;
  const fetchFn = options.fetch ?? globalThis.fetch;
  const timeoutMs = resolveTimeoutMs(options.timeoutMs);
  const pollIntervalMs = resolvePollMs(options.pollIntervalMs);
  const maxBytes = resolveMaxBytes(options.maxBytes);
  const sleep = options.sleep ?? defaultSleep;
  const now = options.now ?? Date.now;
  const create = replicateCreateRequest(model);

  return {
    name: "replicate",
    async generate(input: ImageGenerateInput): Promise<Buffer> {
      const deadline = now() + timeoutMs;
      const payload = buildReplicateInput(model, input);
      const created = await readPrediction(
        await replicateFetch(
          fetchFn,
          create.url,
          {
            method: "POST",
            headers: {
              ...replicateAuthHeaders(apiKey),
              "Content-Type": "application/json",
              Prefer: "wait",
            },
            body: JSON.stringify(create.body(payload)),
          },
          deadline,
          now,
        ),
        "prediction create",
      );

      let prediction = created;
      while (PENDING.has(prediction.status ?? "")) {
        const left = assertTime(deadline, now);
        const pause = Math.min(pollIntervalMs, left);
        if (pause > 0) await sleep(pause);
        assertTime(deadline, now);
        prediction = await readPrediction(
          await replicateFetch(
            fetchFn,
            predictionGetUrl(prediction),
            {
              method: "GET",
              headers: replicateAuthHeaders(apiKey),
            },
            deadline,
            now,
          ),
          "prediction poll",
        );
      }

      const status = prediction.status ?? "";
      if (TERMINAL_FAIL.has(status)) {
        const detail =
          typeof prediction.error === "string" && prediction.error.trim()
            ? prediction.error.trim()
            : status;
        fail(`Replicate prediction ${status}: ${detail}`);
      }
      if (status !== TERMINAL_OK)
        fail(`Replicate prediction ended with status '${status || "unknown"}'`);

      return downloadOutput(
        fetchFn,
        outputUrl(prediction.output),
        apiKey,
        maxBytes,
        deadline,
        now,
      );
    },
  };
}
