import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  createImageProvider,
  ImageProviderError,
} from "../../src/server/images/provider";
import {
  createOpenAiImageProvider,
  DEFAULT_OPENAI_IMAGE_MODEL,
  DEFAULT_OPENAI_IMAGE_SIZE,
  OPENAI_IMAGES_URL,
  type OpenAiFetch,
} from "../../src/server/images/providers/openai";

const fixturePng = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "fixtures/tiny.png"),
);
const fixtureB64 = fixturePng.toString("base64");

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

function mockFetch(
  handler: (
    url: string,
    init?: RequestInit,
  ) => unknown | Response | Promise<unknown | Response>,
): {
  fetch: OpenAiFetch;
  calls: { url: string; init?: RequestInit; body: Record<string, unknown> }[];
} {
  const calls: {
    url: string;
    init?: RequestInit;
    body: Record<string, unknown>;
  }[] = [];
  const fetch: OpenAiFetch = async (input, init) => {
    const url = String(input);
    const body = JSON.parse(String(init?.body ?? "{}")) as Record<
      string,
      unknown
    >;
    calls.push({ url, init, body });
    const result = await handler(url, init);
    if (result instanceof Response) return result;
    return jsonResponse(result);
  };
  return { fetch, calls };
}

describe("OpenAI image provider", () => {
  it("регистрируется как openai и требует ключ", () => {
    expect(() => createImageProvider({ provider: "openai" })).toThrow(
      /IMAGE_API_KEY/,
    );
    expect(
      createImageProvider({ provider: "openai", apiKey: "test-key" }).name,
    ).toBe("openai");
  });

  it("шлёт POST /v1/images/generations и декодирует b64_json", async () => {
    const { fetch, calls } = mockFetch(() => ({
      data: [{ b64_json: fixtureB64 }],
    }));
    const provider = createOpenAiImageProvider({
      apiKey: "test-key",
      fetch,
    });
    const png = await provider.generate({
      prompt: "a red desk lamp",
      negativePrompt: "text",
      size: "1024x1024",
    });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(OPENAI_IMAGES_URL);
    expect(calls[0].init?.method).toBe("POST");
    expect(calls[0].init?.headers).toMatchObject({
      Authorization: "Bearer test-key",
      "Content-Type": "application/json",
    });
    expect(calls[0].body).toEqual({
      model: DEFAULT_OPENAI_IMAGE_MODEL,
      prompt: "a red desk lamp",
      n: 1,
      size: DEFAULT_OPENAI_IMAGE_SIZE,
    });
    expect(png.equals(fixturePng)).toBe(true);
  });

  it("берёт модель из IMAGE_MODEL и всегда запрашивает квадрат", async () => {
    const { fetch, calls } = mockFetch(() => ({
      data: [{ b64_json: fixtureB64 }],
    }));
    const provider = createOpenAiImageProvider({
      apiKey: "test-key",
      model: "gpt-image-1-mini",
      fetch,
    });
    await provider.generate({
      prompt: "monitor",
      size: "1536x1024",
    });
    expect(calls[0].body.model).toBe("gpt-image-1-mini");
    expect(calls[0].body.size).toBe("1024x1024");
  });

  it("для dall-e просит response_format=b64_json", async () => {
    const { fetch, calls } = mockFetch(() => ({
      data: [{ b64_json: fixtureB64 }],
    }));
    const provider = createOpenAiImageProvider({
      apiKey: "test-key",
      model: "dall-e-3",
      fetch,
    });
    await provider.generate({ prompt: "monitor" });
    expect(calls[0].body.response_format).toBe("b64_json");
  });

  it("даёт понятную ошибку на 401", async () => {
    const { fetch } = mockFetch(() =>
      jsonResponse(
        {
          error: {
            message: "Incorrect API key provided",
            code: "invalid_api_key",
          },
        },
        401,
      ),
    );
    const provider = createOpenAiImageProvider({ apiKey: "bad-key", fetch });
    await expect(provider.generate({ prompt: "lamp" })).rejects.toThrow(
      /HTTP 401/,
    );
    await expect(provider.generate({ prompt: "lamp" })).rejects.toBeInstanceOf(
      ImageProviderError,
    );
  });

  it("даёт понятную ошибку на 429", async () => {
    const { fetch } = mockFetch(() =>
      jsonResponse({ error: { message: "Rate limit reached" } }, 429),
    );
    const provider = createOpenAiImageProvider({ apiKey: "test-key", fetch });
    await expect(provider.generate({ prompt: "lamp" })).rejects.toThrow(
      /HTTP 429/,
    );
  });

  it("даёт понятную ошибку на content policy", async () => {
    const { fetch } = mockFetch(() =>
      jsonResponse(
        {
          error: {
            message:
              "Your request was rejected as a result of our safety system.",
            code: "content_policy_violation",
          },
        },
        400,
      ),
    );
    const provider = createOpenAiImageProvider({ apiKey: "test-key", fetch });
    await expect(provider.generate({ prompt: "lamp" })).rejects.toThrow(
      /content policy/,
    );
  });

  it("обрывает запрос по timeoutMs", async () => {
    const fetch: OpenAiFetch = (_url, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          reject(Object.assign(new Error("aborted"), { name: "AbortError" }));
        });
      });
    const provider = createOpenAiImageProvider({
      apiKey: "test-key",
      fetch,
      timeoutMs: 20,
    });
    await expect(provider.generate({ prompt: "lamp" })).rejects.toThrow(
      /timed out/,
    );
  });
});
