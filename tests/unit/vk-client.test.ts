import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  createVkClient,
  VkApiError,
  VK_API_VERSION,
  type VkFetch,
} from "../../src/server/ingest/vk/client";

const fixtures = join(dirname(fileURLToPath(import.meta.url)), "fixtures/vk");
const load = (name: string) =>
  JSON.parse(readFileSync(join(fixtures, name), "utf8")) as unknown;

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

function mockFetch(
  handler: (url: string, body: URLSearchParams) => unknown | Promise<unknown>,
): { fetch: VkFetch; calls: { url: string; body: URLSearchParams }[] } {
  const calls: { url: string; body: URLSearchParams }[] = [];
  const fetch: VkFetch = async (input, init) => {
    const url = String(input);
    const body = new URLSearchParams(String(init?.body ?? ""));
    calls.push({ url, body });
    const result = await handler(url, body);
    if (result instanceof Response) return result;
    return jsonResponse(result);
  };
  return { fetch, calls };
}

describe("VK client", () => {
  it("wall.get передаёт token, версию, owner_id, offset и count", async () => {
    const { fetch, calls } = mockFetch(() => load("wall-page-1.json"));
    const client = createVkClient({ token: "test-token", fetch });
    const page = await client.wallGet({
      ownerId: -100,
      offset: 2,
      count: 2,
    });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe("https://api.vk.com/method/wall.get");
    expect(calls[0].body.get("access_token")).toBe("test-token");
    expect(calls[0].body.get("v")).toBe(VK_API_VERSION);
    expect(calls[0].body.get("owner_id")).toBe("-100");
    expect(calls[0].body.get("offset")).toBe("2");
    expect(calls[0].body.get("count")).toBe("2");
    expect(calls[0].body.get("filter")).toBe("owner");
    expect(page.count).toBe(3);
    expect(page.items[0].text).toBe("Новый пост");
    expect(page.items[0].attachments?.[0].photo?.sizes?.[1]).toEqual({
      type: "x",
      url: "https://example.invalid/x.jpg",
      width: 604,
      height: 453,
    });
  });

  it("принимает domain вместо owner_id", async () => {
    const { fetch, calls } = mockFetch(() => load("wall-page-1.json"));
    const client = createVkClient({
      token: "test-token",
      fetch,
      apiVersion: "5.131",
    });
    await client.wallGet({ domain: "fvt_news", count: 2 });
    expect(calls[0].body.get("domain")).toBe("fvt_news");
    expect(calls[0].body.get("owner_id")).toBeNull();
    expect(calls[0].body.get("v")).toBe("5.131");
  });

  it("пагинирует wall.get по offset/count", async () => {
    const { fetch, calls } = mockFetch((_url, body) =>
      body.get("offset") === "0"
        ? load("wall-page-1.json")
        : load("wall-page-2.json"),
    );
    const client = createVkClient({ token: "test-token", fetch });
    const posts = await client.wallCollect({ ownerId: -100, count: 2 });
    expect(posts.map((p) => p.id)).toEqual([30, 20, 10]);
    expect(calls.map((c) => c.body.get("offset"))).toEqual(["0", "2"]);
    expect(calls.every((c) => c.body.get("count") === "2")).toBe(true);
  });

  it("останавливается по since и не запрашивает следующую страницу зря", async () => {
    const { fetch, calls } = mockFetch((_url, body) =>
      body.get("offset") === "0"
        ? load("wall-page-1.json")
        : load("wall-page-2.json"),
    );
    const client = createVkClient({ token: "test-token", fetch });
    const posts = await client.wallCollect({
      ownerId: -100,
      count: 2,
      since: 1700000250,
    });
    expect(posts.map((p) => p.id)).toEqual([30]);
    expect(calls).toHaveLength(1);
  });

  it("не считает закреплённый старый пост условием остановки since", async () => {
    const { fetch, calls } = mockFetch((_url, body) =>
      body.get("offset") === "0"
        ? load("wall-pinned.json")
        : load("wall-page-2.json"),
    );
    const client = createVkClient({ token: "test-token", fetch });
    const posts = await client.wallCollect({
      ownerId: -100,
      count: 2,
      since: 1700000200,
    });
    expect(posts.map((p) => p.id)).toEqual([30]);
    expect(calls).toHaveLength(2);
  });

  it("groups.getById читает имя и screen_name из массива", async () => {
    const { fetch, calls } = mockFetch(() => load("groups-array.json"));
    const client = createVkClient({ token: "test-token", fetch });
    const group = await client.groupsGetById("fvt_news");
    expect(calls[0].url).toBe("https://api.vk.com/method/groups.getById");
    expect(calls[0].body.get("group_ids")).toBe("fvt_news");
    expect(calls[0].body.get("v")).toBe(VK_API_VERSION);
    expect(group).toMatchObject({
      id: 100,
      name: "ФВТ Новости",
      screen_name: "fvt_news",
    });
  });

  it("groups.getById читает обёртку groups", async () => {
    const { fetch } = mockFetch(() => load("groups-object.json"));
    const client = createVkClient({ token: "test-token", fetch });
    await expect(client.groupsGetById(100)).resolves.toMatchObject({
      name: "ФВТ Новости",
      screen_name: "fvt_news",
    });
  });

  it("бросает VkApiError с кодом VK", async () => {
    const { fetch } = mockFetch(() => load("error-auth.json"));
    const client = createVkClient({ token: "bad", fetch });
    await expect(client.wallGet({ ownerId: -100 })).rejects.toEqual(
      expect.objectContaining({
        name: "VkApiError",
        code: 5,
        method: "wall.get",
        message: "User authorization failed: invalid access_token.",
      }),
    );
    await expect(client.wallGet({ ownerId: -100 })).rejects.toBeInstanceOf(
      VkApiError,
    );
  });

  it("повторяет запрос при лимите VK с backoff", async () => {
    const delays: number[] = [];
    let n = 0;
    const { fetch, calls } = mockFetch(() => {
      n += 1;
      return n === 1 ? load("error-rate-limit.json") : load("wall-page-1.json");
    });
    const client = createVkClient({
      token: "test-token",
      fetch,
      retryBaseMs: 10,
      sleep: async (ms) => {
        delays.push(ms);
      },
    });
    const page = await client.wallGet({ ownerId: -100, count: 2 });
    expect(page.items).toHaveLength(2);
    expect(calls).toHaveLength(2);
    expect(delays).toEqual([10]);
  });

  it("исчерпывает повторы лимита и пробрасывает код 6", async () => {
    const delays: number[] = [];
    const { fetch, calls } = mockFetch(() => load("error-rate-limit.json"));
    const client = createVkClient({
      token: "test-token",
      fetch,
      maxRetries: 2,
      retryBaseMs: 5,
      sleep: async (ms) => {
        delays.push(ms);
      },
    });
    await expect(client.wallGet({ ownerId: -100 })).rejects.toMatchObject({
      code: 6,
    });
    expect(calls).toHaveLength(3);
    expect(delays).toEqual([5, 10]);
  });

  it("требует token и цель стены", async () => {
    expect(() => createVkClient({ token: "  " })).toThrow(
      "VK token is required",
    );
    const { fetch } = mockFetch(() => load("wall-page-1.json"));
    const client = createVkClient({ token: "test-token", fetch });
    await expect(client.wallGet({})).rejects.toThrow(
      "VK wall.get requires ownerId or domain",
    );
  });
});
