import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  createImageProvider,
  ImageProviderError,
} from "../../src/server/images/provider";
import {
  buildReplicateInput,
  createReplicateProvider,
  DEFAULT_REPLICATE_MODEL,
  replicateCreateRequest,
  replicateSupportsNegativePrompt,
  type ReplicateFetch,
} from "../../src/server/images/providers/replicate";

const fixturePng = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "fixtures/tiny.png"),
);

const OUTPUT_URL = "https://replicate.delivery/pbxt/tiny.png";
const PREDICTION_ID = "pred_test_1";
const GET_URL = `https://api.replicate.com/v1/predictions/${PREDICTION_ID}`;

type Call = { url: string; init?: RequestInit };

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function imageResponse(body: Buffer, status = 200) {
  return new Response(new Uint8Array(body), {
    status,
    headers: { "Content-Type": "image/png" },
  });
}

function mockFetch(
  handler: (url: string, init?: RequestInit) => Response | Promise<Response>,
): { fetch: ReplicateFetch; calls: Call[] } {
  const calls: Call[] = [];
  const fetch: ReplicateFetch = async (input, init) => {
    const url = String(input);
    calls.push({ url, init });
    return handler(url, init);
  };
  return { fetch, calls };
}

function parseBody(init?: RequestInit): Record<string, unknown> {
  return JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
}

function header(init: RequestInit | undefined, name: string): string {
  const headers = init?.headers;
  if (!headers) return "";
  if (headers instanceof Headers) return headers.get(name) ?? "";
  if (Array.isArray(headers)) {
    const found = headers.find(
      ([key]) => key.toLowerCase() === name.toLowerCase(),
    );
    return found?.[1] ?? "";
  }
  const record = headers as Record<string, string>;
  const key = Object.keys(record).find(
    (item) => item.toLowerCase() === name.toLowerCase(),
  );
  return key ? record[key] : "";
}

describe("Replicate image provider", () => {
  it("регистрируется вместо заглушки", () => {
    const provider = createImageProvider({
      provider: "replicate",
      apiKey: "test-key",
    });
    expect(provider.name).toBe("replicate");
  });

  it("создаёт prediction с Prefer: wait, flux-schnell и квадратом", async () => {
    const { fetch, calls } = mockFetch((url) => {
      if (url.endsWith("/predictions") && !url.includes(PREDICTION_ID))
        return jsonResponse({
          id: PREDICTION_ID,
          status: "succeeded",
          output: [OUTPUT_URL],
          urls: { get: GET_URL },
        });
      if (url === OUTPUT_URL) return imageResponse(fixturePng);
      throw new Error("unexpected url " + url);
    });
    const provider = createReplicateProvider({ apiKey: "test-key" }, { fetch });
    const png = await provider.generate({
      prompt: "белый монитор",
      negativePrompt: "text, watermark",
    });
    expect(png.equals(fixturePng)).toBe(true);
    expect(calls).toHaveLength(2);
    expect(calls[0].url).toBe(
      `https://api.replicate.com/v1/models/${DEFAULT_REPLICATE_MODEL}/predictions`,
    );
    expect(calls[0].init?.method).toBe("POST");
    expect(header(calls[0].init, "Authorization")).toBe("Bearer test-key");
    expect(header(calls[0].init, "Prefer")).toBe("wait");
    expect(parseBody(calls[0].init)).toEqual({
      input: { prompt: "белый монитор", aspect_ratio: "1:1" },
    });
    expect(calls[1].url).toBe(OUTPUT_URL);
    expect(header(calls[1].init, "Authorization")).toBe("Bearer test-key");
  });

  it("берёт модель из IMAGE_MODEL и шлёт negative_prompt для SDXL", async () => {
    const { fetch, calls } = mockFetch((url) => {
      if (url.includes("/models/stability-ai/sdxl/predictions"))
        return jsonResponse({
          id: PREDICTION_ID,
          status: "succeeded",
          output: OUTPUT_URL,
        });
      if (url === OUTPUT_URL) return imageResponse(fixturePng);
      throw new Error("unexpected url " + url);
    });
    const direct = createReplicateProvider(
      { apiKey: "test-key", model: "stability-ai/sdxl" },
      { fetch },
    );
    await direct.generate({
      prompt: "кот",
      negativePrompt: "blur",
      size: "768x768",
    });
    expect(calls[0].url).toBe(
      "https://api.replicate.com/v1/models/stability-ai/sdxl/predictions",
    );
    expect(parseBody(calls[0].init)).toEqual({
      input: {
        prompt: "кот",
        width: 768,
        height: 768,
        negative_prompt: "blur",
      },
    });
  });

  it("poll, если Prefer: wait вернул processing", async () => {
    let polls = 0;
    const { fetch, calls } = mockFetch((url) => {
      if (url.endsWith("/models/black-forest-labs/flux-schnell/predictions"))
        return jsonResponse({
          id: PREDICTION_ID,
          status: "processing",
          urls: { get: GET_URL },
        });
      if (url === GET_URL) {
        polls += 1;
        if (polls === 1)
          return jsonResponse({
            id: PREDICTION_ID,
            status: "processing",
            urls: { get: GET_URL },
          });
        return jsonResponse({
          id: PREDICTION_ID,
          status: "succeeded",
          output: [OUTPUT_URL],
        });
      }
      if (url === OUTPUT_URL) return imageResponse(fixturePng);
      throw new Error("unexpected url " + url);
    });
    const sleeps: number[] = [];
    const provider = createReplicateProvider(
      { apiKey: "test-key" },
      {
        fetch,
        pollIntervalMs: 5,
        sleep: async (ms) => {
          sleeps.push(ms);
        },
      },
    );
    const png = await provider.generate({ prompt: "клавиатура" });
    expect(png.equals(fixturePng)).toBe(true);
    expect(polls).toBe(2);
    expect(sleeps).toEqual([5, 5]);
    expect(calls.map((call) => call.url)).toEqual([
      "https://api.replicate.com/v1/models/black-forest-labs/flux-schnell/predictions",
      GET_URL,
      GET_URL,
      OUTPUT_URL,
    ]);
  });

  it("создаёт prediction по version id через /v1/predictions", async () => {
    const version = "a".repeat(64);
    const { fetch, calls } = mockFetch((url) => {
      if (url === "https://api.replicate.com/v1/predictions")
        return jsonResponse({
          id: PREDICTION_ID,
          status: "succeeded",
          output: OUTPUT_URL,
        });
      if (url === OUTPUT_URL) return imageResponse(fixturePng);
      throw new Error("unexpected url " + url);
    });
    const provider = createReplicateProvider(
      { apiKey: "test-key", model: version },
      { fetch },
    );
    await provider.generate({ prompt: "мышь" });
    expect(parseBody(calls[0].init)).toEqual({
      version,
      input: { prompt: "мышь", width: 1024, height: 1024 },
    });
  });

  it("требует ключ и отклоняет пустой prompt", async () => {
    expect(() => createReplicateProvider({})).toThrow(/IMAGE_API_KEY/);
    expect(() => createImageProvider({ provider: "replicate" })).toThrow(
      ImageProviderError,
    );
    const { fetch } = mockFetch(() => {
      throw new Error("network should not be used");
    });
    const provider = createReplicateProvider({ apiKey: "test-key" }, { fetch });
    await expect(provider.generate({ prompt: "  " })).rejects.toThrow(
      /prompt is empty/,
    );
  });

  it("поднимает понятную ошибку HTTP и failed prediction", async () => {
    const http = mockFetch(() =>
      jsonResponse({ detail: "Invalid token" }, 401),
    );
    await expect(
      createReplicateProvider(
        { apiKey: "bad" },
        { fetch: http.fetch },
      ).generate({ prompt: "кот" }),
    ).rejects.toThrow(/HTTP 401: Invalid token/);

    const failed = mockFetch(() =>
      jsonResponse({
        id: PREDICTION_ID,
        status: "failed",
        error: "NSFW content detected",
      }),
    );
    await expect(
      createReplicateProvider(
        { apiKey: "test-key" },
        { fetch: failed.fetch },
      ).generate({ prompt: "кот" }),
    ).rejects.toThrow(/failed: NSFW content detected/);
  });

  it("обрывает generate по timeout", async () => {
    const fetch: ReplicateFetch = (_input, init) =>
      new Promise((_, reject) => {
        init?.signal?.addEventListener("abort", () => {
          const error = new Error("aborted");
          error.name = "AbortError";
          reject(error);
        });
      });
    const provider = createReplicateProvider(
      { apiKey: "test-key" },
      { fetch, timeoutMs: 20 },
    );
    await expect(provider.generate({ prompt: "кот" })).rejects.toThrow(
      /timed out/,
    );
  });
});

describe("Replicate helpers", () => {
  it("не шлёт negative_prompt в FLUX и шлёт в SDXL", () => {
    expect(replicateSupportsNegativePrompt(DEFAULT_REPLICATE_MODEL)).toBe(
      false,
    );
    expect(replicateSupportsNegativePrompt("stability-ai/sdxl")).toBe(true);
    expect(
      buildReplicateInput("black-forest-labs/flux-schnell", {
        prompt: "монитор",
        negativePrompt: "text",
      }),
    ).toEqual({ prompt: "монитор", aspect_ratio: "1:1" });
  });

  it("выбирает endpoint по формату модели", () => {
    expect(replicateCreateRequest("black-forest-labs/flux-schnell").url).toBe(
      "https://api.replicate.com/v1/models/black-forest-labs/flux-schnell/predictions",
    );
    expect(replicateCreateRequest("b".repeat(64)).url).toBe(
      "https://api.replicate.com/v1/predictions",
    );
  });
});
