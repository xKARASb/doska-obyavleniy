import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import {
  loadIngestConfig,
  requireImageConfig,
} from "../../src/server/ingest/config";
import {
  createImageProvider,
  DEFAULT_IMAGE_PROVIDER,
  FAKE_PNG,
  ImageProviderError,
  imageProviders,
  registerImageProvider,
  type ImageProvider,
} from "../../src/server/images/provider";

const fixturePng = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "fixtures/tiny.png"),
);

const stub: ImageProvider = {
  name: "stub",
  async generate() {
    return Buffer.from("stub");
  },
};

afterEach(() => {
  imageProviders.delete("stub");
});

describe("Image provider registry", () => {
  it("по умолчанию выбирает none", async () => {
    const provider = createImageProvider();
    expect(DEFAULT_IMAGE_PROVIDER).toBe("none");
    expect(provider.name).toBe("none");
    await expect(provider.generate({ prompt: "кот" })).rejects.toThrow(
      /IMAGE_PROVIDER=none/,
    );
  });
  it("fake возвращает фикстурный PNG", async () => {
    const provider = createImageProvider({ provider: "fake" });
    expect(provider.name).toBe("fake");
    const png = await provider.generate({
      prompt: "монитор",
      negativePrompt: "text",
      size: "1024x1024",
    });
    expect(
      png.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex")),
    ).toBe(true);
    expect(png.equals(fixturePng)).toBe(true);
    expect(png.equals(FAKE_PNG)).toBe(true);
  });
  it("держит openai и replicate в карте и не реализует HTTP", () => {
    expect(imageProviders.has("openai")).toBe(true);
    expect(imageProviders.has("replicate")).toBe(true);
    expect(() => createImageProvider({ provider: "openai" })).toThrow(
      /openai.*not implemented/,
    );
    expect(() => createImageProvider({ provider: "replicate" })).toThrow(
      /replicate.*not implemented/,
    );
  });
  it("добавление провайдера — одна запись в карте", () => {
    registerImageProvider("stub", () => stub);
    expect(createImageProvider({ provider: "stub" }).name).toBe("stub");
  });
  it("отклоняет неизвестное имя", () => {
    expect(() => createImageProvider({ provider: "unknown" })).toThrow(
      ImageProviderError,
    );
    expect(() => createImageProvider({ provider: "unknown" })).toThrow(
      /Unknown image provider: unknown/,
    );
  });
});

describe("Image config", () => {
  it("пустое окружение не включает секцию images", () => {
    expect(loadIngestConfig({}).images).toBeUndefined();
    expect(loadIngestConfig({ IMAGE_PROVIDER: "none" }).images).toBeUndefined();
    expect(() => requireImageConfig(loadIngestConfig({}))).toThrow(
      /IMAGE_PROVIDER/,
    );
  });
  it("читает IMAGE_PROVIDER, IMAGE_API_KEY и IMAGE_MODEL", () => {
    expect(
      loadIngestConfig({
        IMAGE_PROVIDER: " fake ",
        IMAGE_API_KEY: " key ",
        IMAGE_MODEL: " test-model ",
      }),
    ).toEqual({
      images: { provider: "fake", apiKey: "key", model: "test-model" },
    });
  });
  it("секция images независима от VK и Telegram", () => {
    const config = loadIngestConfig({
      VK_TOKEN: "vk-token",
      VK_GROUP_IDS: "1",
      IMAGE_PROVIDER: "openai",
      IMAGE_API_KEY: "img-key",
    });
    expect(config.vk?.token).toBe("vk-token");
    expect(config.tg).toBeUndefined();
    expect(requireImageConfig(config)).toEqual({
      provider: "openai",
      apiKey: "img-key",
    });
    expect(() => createImageProvider(requireImageConfig(config))).toThrow(
      /openai.*not implemented/,
    );
  });
});
