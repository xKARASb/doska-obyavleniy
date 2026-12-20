import { describe, it, expect } from "vitest";
import {
  loadIngestConfig,
  requireVkConfig,
  requireTgConfig,
  requireIngestAuthorId,
  requireImageConfig,
} from "../../src/server/ingest/config";

const vkEnv = {
  VK_TOKEN: "vk-token",
  VK_GROUP_IDS: " -1, club2 , ",
};
const tgEnv = {
  TG_API_ID: "12345",
  TG_API_HASH: "hash",
  TG_SESSION: "session-string",
  TG_CHANNELS: "news, @board",
};
const author = "20060000-0000-4000-8000-000000000099";

describe("Ingest config", () => {
  it("читает пустое окружение без ошибки", () => {
    expect(loadIngestConfig({})).toEqual({});
  });
  it("включает VK без Telegram и наоборот", () => {
    expect(loadIngestConfig(vkEnv)).toEqual({
      vk: { token: "vk-token", groupIds: ["-1", "club2"] },
    });
    expect(loadIngestConfig(tgEnv)).toEqual({
      tg: {
        apiId: 12345,
        apiHash: "hash",
        session: "session-string",
        channels: ["news", "@board"],
      },
    });
  });
  it("читает обе секции и автора", () => {
    expect(
      loadIngestConfig({ ...vkEnv, ...tgEnv, INGEST_AUTHOR_ID: author }),
    ).toEqual({
      vk: { token: "vk-token", groupIds: ["-1", "club2"] },
      tg: {
        apiId: 12345,
        apiHash: "hash",
        session: "session-string",
        channels: ["news", "@board"],
      },
      authorId: author,
    });
  });
  it("бросает только при использовании секции без переменных", () => {
    const onlyVk = loadIngestConfig(vkEnv);
    expect(requireVkConfig(onlyVk).token).toBe("vk-token");
    expect(() => requireTgConfig(onlyVk)).toThrow(
      /Telegram ingest is not configured: set TG_API_ID, TG_API_HASH, TG_SESSION and TG_CHANNELS/,
    );
    const onlyTg = loadIngestConfig(tgEnv);
    expect(requireTgConfig(onlyTg).apiId).toBe(12345);
    expect(() => requireVkConfig(onlyTg)).toThrow(
      /VK ingest is not configured: set VK_TOKEN and VK_GROUP_IDS/,
    );
  });
  it("неполная секция не мешает загрузке, но ломает использование", () => {
    const config = loadIngestConfig({ VK_TOKEN: "vk-token" });
    expect(config.vk).toBeUndefined();
    expect(() => requireVkConfig(config)).toThrow(
      /VK ingest is not configured: set VK_TOKEN and VK_GROUP_IDS/,
    );
  });
  it("отклоняет неверный TG_API_ID и INGEST_AUTHOR_ID", () => {
    expect(() => loadIngestConfig({ TG_API_ID: "abc" })).toThrow();
    expect(() =>
      loadIngestConfig({ INGEST_AUTHOR_ID: "not-a-uuid" }),
    ).toThrow();
  });
  it("требует INGEST_AUTHOR_ID только при использовании", () => {
    expect(() => requireIngestAuthorId(loadIngestConfig({}))).toThrow(
      /INGEST_AUTHOR_ID/,
    );
    expect(
      requireIngestAuthorId(loadIngestConfig({ INGEST_AUTHOR_ID: author })),
    ).toBe(author);
  });
  it("читает опциональную секцию генерации картинок", () => {
    expect(loadIngestConfig({ IMAGE_PROVIDER: "none" })).toEqual({});
    expect(
      loadIngestConfig({
        IMAGE_PROVIDER: "replicate",
        IMAGE_MODEL: "flux",
      }),
    ).toEqual({ images: { provider: "replicate", model: "flux" } });
    expect(() => requireImageConfig(loadIngestConfig({}))).toThrow(
      /IMAGE_PROVIDER/,
    );
  });
});
