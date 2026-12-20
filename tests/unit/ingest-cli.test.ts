import { describe, expect, it } from "vitest";
import { INGEST_USAGE, parseIngestArgs } from "../../scripts/ingest";

describe("parseIngestArgs", () => {
  it("читает команду vk без флагов", () => {
    expect(parseIngestArgs(["vk"])).toEqual({
      command: "vk",
      dryRun: false,
    });
  });
  it("читает tg и all с флагами", () => {
    expect(
      parseIngestArgs(["tg", "--dry-run", "--limit", "5", "--only", "@news"]),
    ).toEqual({
      command: "tg",
      dryRun: true,
      limit: 5,
      only: "@news",
    });
    expect(parseIngestArgs(["all", "--limit=3", "--only=club1"])).toEqual({
      command: "all",
      dryRun: false,
      limit: 3,
      only: "club1",
    });
    expect(parseIngestArgs(["vk", "--only", "-1"])).toEqual({
      command: "vk",
      dryRun: false,
      only: "-1",
    });
  });
  it("принимает флаги в любом порядке", () => {
    expect(
      parseIngestArgs(["vk", "--only", "123", "--dry-run", "--limit", "1"]),
    ).toEqual({
      command: "vk",
      dryRun: true,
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
    expect(() => parseIngestArgs(["all", "extra"])).toThrow(
      /Unexpected argument: extra/,
    );
  });
});
