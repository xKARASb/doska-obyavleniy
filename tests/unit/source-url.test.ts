import { describe, it, expect } from "vitest";
import { safeSourceUrl } from "../../src/source";
import { posts } from "../../src/server/read";
import type { DB } from "../../src/server/db";

describe("safeSourceUrl", () => {
  it("пускает http(s) ссылки vk.com и t.me", () => {
    expect(safeSourceUrl("https://vk.com/wall-100_42")).toEqual({
      href: "https://vk.com/wall-100_42",
      kind: "vk",
      label: "VK",
    });
    expect(safeSourceUrl("http://vk.com/wall-1_2")?.kind).toBe("vk");
    expect(safeSourceUrl("https://www.vk.com/wall-1_2")?.kind).toBe("vk");
    expect(safeSourceUrl("https://m.vk.com/wall-1_2")?.kind).toBe("vk");
    expect(safeSourceUrl("https://t.me/fvt_news/7")).toEqual({
      href: "https://t.me/fvt_news/7",
      kind: "tg",
      label: "Telegram",
    });
    expect(safeSourceUrl("http://t.me/fvt_news/7")?.kind).toBe("tg");
    expect(safeSourceUrl("  https://t.me/fvt_news/7  ")?.href).toBe(
      "https://t.me/fvt_news/7",
    );
  });

  it("отклоняет чужие схемы, хосты и учётные данные", () => {
    expect(safeSourceUrl("javascript:alert(1)")).toBeNull();
    expect(safeSourceUrl("data:text/html,hi")).toBeNull();
    expect(safeSourceUrl("file:///etc/passwd")).toBeNull();
    expect(safeSourceUrl("/wall-1_2")).toBeNull();
    expect(safeSourceUrl("https://example.invalid/post")).toBeNull();
    expect(safeSourceUrl("https://vk.com.evil.example/wall-1_2")).toBeNull();
    expect(safeSourceUrl("https://notvk.com/wall-1_2")).toBeNull();
    expect(safeSourceUrl("https://telegram.me/fvt_news/7")).toBeNull();
    expect(safeSourceUrl("https://t.me.evil.example/fvt_news/7")).toBeNull();
    expect(safeSourceUrl("https://user:pass@vk.com/wall-1_2")).toBeNull();
    expect(safeSourceUrl("https://user@t.me/fvt_news/7")).toBeNull();
    expect(safeSourceUrl("")).toBeNull();
    expect(safeSourceUrl("   ")).toBeNull();
    expect(safeSourceUrl(null)).toBeNull();
    expect(safeSourceUrl(undefined)).toBeNull();
  });
});

describe("posts one", () => {
  it("читает source_url и отдаёт только безопасный адрес", async () => {
    const calls: string[] = [];
    const db = {
      query: async (sql: string) => {
        calls.push(sql);
        return {
          rows: [
            { id: "1", source_url: "https://vk.com/wall-100_42" },
            { id: "2", source_url: "javascript:alert(1)" },
          ],
        };
      },
    } as unknown as DB;
    const rows = await posts(db, "one", {
      id: "20060000-0000-4000-8000-000000000001",
    });
    expect(calls[0]).toMatch(/a\.source_url/);
    expect(rows[0].source_url).toBe("https://vk.com/wall-100_42");
    expect(rows[1].source_url).toBeNull();
  });

  it("не выбирает source_url для стены", async () => {
    const calls: string[] = [];
    const db = {
      query: async (sql: string) => {
        calls.push(sql);
        return { rows: [] };
      },
    } as unknown as DB;
    await posts(db, "wall", {});
    expect(calls[0]).not.toMatch(/a\.source_url/);
  });
});
