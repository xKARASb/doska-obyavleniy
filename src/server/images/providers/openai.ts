import {
  ImageProviderError,
  type ImageProvider,
  type ImageProviderConfig,
} from "../provider";

export const OPENAI_IMAGES_URL = "https://api.openai.com/v1/images/generations";
export const DEFAULT_OPENAI_IMAGE_MODEL = "gpt-image-1";
export const DEFAULT_OPENAI_IMAGE_SIZE = "1024x1024";
export const DEFAULT_OPENAI_TIMEOUT_MS = 60_000;

export type OpenAiFetch = (
  input: string | URL | Request,
  init?: RequestInit,
) => Promise<Response>;

export type OpenAiImageProviderOptions = ImageProviderConfig & {
  fetch?: OpenAiFetch;
  timeoutMs?: number;
};

type OpenAiErrorBody = {
  error?: {
    message?: string;
    type?: string;
    code?: string;
  };
};

function resolveTimeoutMs(timeoutMs: number | undefined): number {
  if (timeoutMs === undefined) return DEFAULT_OPENAI_TIMEOUT_MS;
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0)
    throw new ImageProviderError("timeoutMs must be a positive number");
  return timeoutMs;
}

function squareSize(size: string | undefined): string {
  const value = size?.trim();
  if (!value) return DEFAULT_OPENAI_IMAGE_SIZE;
  const match = /^(\d+)x(\d+)$/.exec(value);
  if (match && match[1] === match[2]) return value;
  return DEFAULT_OPENAI_IMAGE_SIZE;
}

function isGptImageModel(model: string): boolean {
  return model.startsWith("gpt-image");
}

function errorPayload(json: unknown): OpenAiErrorBody["error"] | undefined {
  if (!json || typeof json !== "object") return undefined;
  const error = (json as OpenAiErrorBody).error;
  if (!error || typeof error !== "object") return undefined;
  return error;
}

function isContentPolicy(status: number, error: OpenAiErrorBody["error"]) {
  const code = error?.code?.toLowerCase() ?? "";
  const type = error?.type?.toLowerCase() ?? "";
  const message = error?.message?.toLowerCase() ?? "";
  if (
    code.includes("content_policy") ||
    code.includes("moderation") ||
    type.includes("content_policy")
  )
    return true;
  if (
    /content policy|safety system|moderation_blocked|rejected as a result of our safety/.test(
      message,
    )
  )
    return true;
  return status === 400 && /safety|policy|moderation/.test(message);
}

function apiError(status: number, json: unknown): ImageProviderError {
  const error = errorPayload(json);
  const detail = error?.message?.trim();
  if (status === 401)
    return new ImageProviderError(
      "OpenAI image API rejected the API key (HTTP 401)",
    );
  if (status === 429)
    return new ImageProviderError(
      "OpenAI image API rate limited the request (HTTP 429)",
    );
  if (isContentPolicy(status, error))
    return new ImageProviderError(
      "OpenAI image API rejected the prompt due to content policy",
    );
  const suffix = detail ? `: ${detail}` : "";
  return new ImageProviderError(
    `OpenAI image API request failed (HTTP ${status})${suffix}`,
  );
}

function decodeImage(json: unknown): Buffer {
  if (!json || typeof json !== "object")
    throw new ImageProviderError("OpenAI image API returned a non-object body");
  const data = (json as { data?: unknown }).data;
  if (!Array.isArray(data) || !data[0] || typeof data[0] !== "object")
    throw new ImageProviderError("OpenAI image API returned no image data");
  const b64 = (data[0] as { b64_json?: unknown }).b64_json;
  if (typeof b64 !== "string" || !b64.trim())
    throw new ImageProviderError(
      "OpenAI image API returned no b64_json image payload",
    );
  const buffer = Buffer.from(b64, "base64");
  if (!buffer.length)
    throw new ImageProviderError("OpenAI image API returned an empty image");
  return buffer;
}

async function readJson(res: Response): Promise<unknown> {
  const text = await res.text();
  if (!text.trim()) return undefined;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new ImageProviderError(
      `OpenAI image API returned invalid JSON (HTTP ${res.status})`,
    );
  }
}

export function createOpenAiImageProvider(
  options: OpenAiImageProviderOptions = {},
): ImageProvider {
  const apiKey = options.apiKey?.trim();
  if (!apiKey)
    throw new ImageProviderError(
      "OpenAI image provider requires IMAGE_API_KEY",
    );
  const model = options.model?.trim() || DEFAULT_OPENAI_IMAGE_MODEL;
  const fetchFn = options.fetch ?? globalThis.fetch;
  const timeoutMs = resolveTimeoutMs(options.timeoutMs);

  return {
    name: "openai",
    async generate({ prompt, size }) {
      const text = prompt.trim();
      if (!text) throw new ImageProviderError("OpenAI image prompt is empty");

      const body: Record<string, string | number> = {
        model,
        prompt: text,
        n: 1,
        size: squareSize(size),
      };
      if (!isGptImageModel(model)) body.response_format = "b64_json";

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const res = await fetchFn(OPENAI_IMAGES_URL, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${apiKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(body),
          signal: controller.signal,
        });
        const json = await readJson(res);
        if (!res.ok) throw apiError(res.status, json);
        return decodeImage(json);
      } catch (error) {
        if (error instanceof ImageProviderError) throw error;
        if (controller.signal.aborted)
          throw new ImageProviderError("OpenAI image API request timed out");
        throw error;
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
