import { describe, expect, it } from "vitest";
import {
  INGEST_USAGE,
  ingestClassifyProviderLabel,
  ingestImageProviderLabel,
  parseIngestArgs,
} from "../../scripts/ingest";
import { createClassifyProvider } from "../../src/server/ingest/classify/provider";

describe("parseIngestArgs", () => {
  it("читает команду vk без флагов", () => {
    expect(parseIngestArgs(["vk"])).toEqual({
      command: "vk",
      dryRun: false,
      noImages: false,
      noClassify: false,
    });
  });
  it("читает tg и all с флагами", () => {
    expect(
      parseIngestArgs(["tg", "--dry-run", "--limit", "5", "--only", "@news"]),
    ).toEqual({
      command: "tg",
      dryRun: true,
      noImages: false,
      noClassify: false,
      limit: 5,
      only: "@news",
    });
    expect(parseIngestArgs(["all", "--limit=3", "--only=club1"])).toEqual({
      command: "all",
      dryRun: false,
      noImages: false,
      noClassify: false,
      limit: 3,
      only: "club1",
    });
    expect(parseIngestArgs(["vk", "--only", "-1"])).toEqual({
      command: "vk",
      dryRun: false,
      noImages: false,
      noClassify: false,
      only: "-1",
    });
    expect(parseIngestArgs(["vk", "--no-images"])).toEqual({
      command: "vk",
      dryRun: false,
      noImages: true,
      noClassify: false,
    });
    expect(parseIngestArgs(["vk", "--no-classify"])).toEqual({
      command: "vk",
      dryRun: false,
      noImages: false,
      noClassify: true,
    });
  });
  it("принимает флаги в любом порядке", () => {
    expect(
      parseIngestArgs(["vk", "--only", "123", "--dry-run", "--limit", "1"]),
    ).toEqual({
      command: "vk",
      dryRun: true,
      noImages: false,
      noClassify: false,
      limit: 1,
      only: "123",
    });
  });
  it("требует команду", () => {
    expect(() => parseIngestArgs([])).toThrow(INGEST_USAGE);
  });
  it("отклоняет неизвестную команду и флаг", () => {
    expect(() => parseIngestArgs(["images"])).toThrow(
      /Unknown ingest command: images/,
    );
    expect(() => parseIngestArgs(["vk", "--force"])).toThrow(
      /Unknown flag: --force/,
    );
  });
  it("проверяет --limit и --only", () => {
    expect(() => parseIngestArgs(["vk", "--limit"])).toThrow(
      /--limit requires a value/,
    );
    expect(() => parseIngestArgs(["vk", "--limit", "0"])).toThrow(
      /--limit must be a positive integer/,
    );
    expect(() => parseIngestArgs(["vk", "--limit", "abc"])).toThrow(
      /--limit must be a positive integer/,
    );
    expect(() => parseIngestArgs(["tg", "--only"])).toThrow(
      /--only requires a value/,
    );
    expect(() => parseIngestArgs(["tg", "--only", "--dry-run"])).toThrow(
      /--only requires a value/,
    );
  });
  it("отклоняет повтор флага и лишний аргумент", () => {
    expect(() => parseIngestArgs(["vk", "--dry-run", "--dry-run"])).toThrow(
      /Duplicate flag: --dry-run/,
    );
    expect(() => parseIngestArgs(["vk", "--no-images", "--no-images"])).toThrow(
      /Duplicate flag: --no-images/,
    );
    expect(() =>
      parseIngestArgs(["vk", "--no-classify", "--no-classify"]),
    ).toThrow(/Duplicate flag: --no-classify/);
    expect(() => parseIngestArgs(["all", "extra"])).toThrow(
      /Unexpected argument: extra/,
    );
  });
});

describe("ingestImageProviderLabel", () => {
  it("печатает имя провайдера, library only или off", () => {
    expect(
      ingestImageProviderLabel(
        { name: "openai", generate: async () => Buffer.alloc(0) },
        false,
      ),
    ).toBe("openai");
    expect(ingestImageProviderLabel(null, false)).toBe("library only");
    expect(ingestImageProviderLabel(null, true)).toBe("off");
  });
});

describe("ingestClassifyProviderLabel", () => {
  it("печатает имя провайдера, none или off", () => {
    expect(
      ingestClassifyProviderLabel(
        createClassifyProvider({ provider: "fake" }),
        false,
      ),
    ).toBe("fake");
    expect(ingestClassifyProviderLabel(null, true)).toBe("off");
  });
});
