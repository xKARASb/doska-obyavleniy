import { describe, it, expect } from "vitest";
import { sources, type SourceRow } from "../../src/server/read";
import type { DB } from "../../src/server/db";

const row: SourceRow = {
  id: "20060000-0000-4000-8000-0000000000a8",
  kind: "vk",
  external_id: "-1",
  title: "ФВТ",
  enabled: true,
  cursor: "42",
  last_error: null,
  updated: new Date("2026-12-20T10:00:00Z"),
  ingested: 3,
};

describe("Источники", () => {
  it("читает список источников и число ingested", async () => {
    const calls: string[] = [];
    const db = {
      query: async (sql: string) => {
        calls.push(sql);
        return { rows: [row] };
      },
    } as unknown as DB;
    await expect(sources(db)).resolves.toEqual([row]);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatch(/from sources/i);
    expect(calls[0]).toMatch(/ingested/i);
    expect(calls[0]).toMatch(/staff\(\)/);
    expect(calls[0]).toMatch(/last_error/);
    expect(calls[0]).toMatch(/cursor/);
  });
});
