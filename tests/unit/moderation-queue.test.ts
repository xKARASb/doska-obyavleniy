import { describe, it, expect } from "vitest";
import { posts, queueFrom } from "../../src/server/read";
import type { DB } from "../../src/server/db";

function mockDb() {
  const calls: { sql: string; params: unknown[] }[] = [];
  const db = {
    query: async (sql: string, params: unknown[] = []) => {
      calls.push({ sql, params });
      return { rows: [] };
    },
  } as unknown as DB;
  return { db, calls };
}

describe("Очередь модерации", () => {
  it("нормализует from: ingest, users, иначе all", () => {
    expect(queueFrom({})).toBe("all");
    expect(queueFrom({ from: "all" })).toBe("all");
    expect(queueFrom({ from: "ingest" })).toBe("ingest");
    expect(queueFrom({ from: "users" })).toBe("users");
    expect(queueFrom({ from: "vk" })).toBe("all");
  });
  it("по умолчанию не фильтрует очередь, но читает kind источника", async () => {
    const { db, calls } = mockDb();
    await posts(db, "admin", { status: "pending_review" });
    expect(calls).toHaveLength(1);
    expect(calls[0].sql).toMatch(/staff\(\)/);
    expect(calls[0].sql).toMatch(/ingest_kind/);
    expect(calls[0].sql).toMatch(/join sources src/);
    expect(calls[0].sql).not.toMatch(/exists\(select 1 from ingested/);
    expect(calls[0].params).toContain("pending_review");
  });
  it("from=ingest оставляет только объявления с записью ingested", async () => {
    const { db, calls } = mockDb();
    await posts(db, "admin", { status: "pending_review", from: "ingest" });
    expect(calls[0].sql).toMatch(
      /exists\(select 1 from ingested ing where ing\.announcement_id=a\.id\)/,
    );
    expect(calls[0].sql).not.toMatch(/not exists\(select 1 from ingested/);
  });
  it("from=users исключает объявления с записью ingested", async () => {
    const { db, calls } = mockDb();
    await posts(db, "admin", { status: "pending_review", from: "users" });
    expect(calls[0].sql).toMatch(
      /not exists\(select 1 from ingested ing where ing\.announcement_id=a\.id\)/,
    );
  });
  it("стена и деталь не читают ingested", async () => {
    const wall = mockDb();
    await posts(wall.db, "wall", {});
    expect(wall.calls[0].sql).not.toMatch(/ingested/);
    const one = mockDb();
    await posts(one.db, "one", { id: "20060000-0000-4000-8000-000000000001" });
    expect(one.calls[0].sql).not.toMatch(/ingested/);
  });
  it("главная берёт только ingest и весь пул без страницы SQL", async () => {
    const home = mockDb();
    await posts(home.db, "home", {}, 2);
    expect(home.calls[0].sql).toMatch(/ingested_post\(a\.id\)/);
    expect(home.calls[0].sql).toMatch(/a\.status='published'/);
    expect(home.calls[0].sql).not.toMatch(/limit /);
    expect(home.calls[0].params).toEqual([]);
  });
});
