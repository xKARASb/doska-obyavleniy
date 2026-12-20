import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { Client } from "pg";
import {
  ensureIngestAuthor,
  INGEST_AUTHOR_ID,
} from "../../scripts/ingest-author";
import type { VkConfig } from "../../src/server/ingest/config";
import {
  vkGroup,
  vkWallPost,
  type VkClient,
  type VkGroup,
  type VkWallPost,
  type WallCollectParams,
} from "../../src/server/ingest/vk/client";
import { runVkIngest } from "../../src/server/ingest/vk/run";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");
const url = process.env.OWNER_URL;

const fixtures = join(dirname(fileURLToPath(import.meta.url)), "fixtures/vk");
const load = (name: string) =>
  JSON.parse(readFileSync(join(fixtures, name), "utf8")) as unknown;

const group = vkGroup.parse(load("normalize-group.json"));
const textPost = vkWallPost.parse(load("normalize-text.json"));
const photoPost = vkWallPost.parse(load("normalize-photo.json"));
const adsPost = vkWallPost.parse(load("normalize-ads.json"));
const emptyPost = vkWallPost.parse(load("normalize-empty.json"));

function fakeClient({
  groups,
  walls,
}: {
  groups: Record<string, VkGroup | Error>;
  walls: Record<number, VkWallPost[]>;
}): VkClient & { collectCalls: WallCollectParams[] } {
  const collectCalls: WallCollectParams[] = [];
  return {
    collectCalls,
    async groupsGetById(groupId) {
      const hit = groups[String(groupId)];
      if (!hit) throw new Error("VK group not found: " + groupId);
      if (hit instanceof Error) throw hit;
      return hit;
    },
    async wallGet() {
      throw new Error("wallGet is unused");
    },
    async wallCollect(params) {
      collectCalls.push(params);
      const owner = Math.abs(Number(params.ownerId));
      let posts = [...(walls[owner] ?? [])];
      if (params.since !== undefined)
        posts = posts.filter((post) => post.date >= params.since!);
      if (params.count !== undefined) posts = posts.slice(0, params.count);
      return posts;
    },
  };
}

describe.skipIf(!url)("runVkIngest + postgres", () => {
  const c = new Client({ connectionString: url });
  const createdSources: string[] = [];
  const createdPosts: string[] = [];

  beforeAll(async () => {
    await c.connect();
    await ensureIngestAuthor(c);
    await c.query(
      "insert into templates(slug,name) values('txt','Блокнот'),('photo','Фотография'),('print','Чертёж') on conflict do nothing",
    );
    await c.query(
      "insert into categories(slug,name) values('news','Новости'),('other','Разное') on conflict do nothing",
    );
  });

  afterAll(async () => {
    if (createdPosts.length)
      await c.query("delete from announcements where id = any($1::uuid[])", [
        createdPosts,
      ]);
    if (createdSources.length)
      await c.query("delete from sources where id = any($1::uuid[])", [
        createdSources,
      ]);
    await c.end();
  });

  async function trackSource(externalId: string) {
    const row = (
      await c.query(
        "select id from sources where kind='vk' and external_id=$1",
        [externalId],
      )
    ).rows[0];
    if (row?.id) createdSources.push(String(row.id));
    return row?.id as string | undefined;
  }

  async function trackPosts(sourceId: string) {
    const rows = (
      await c.query(
        "select announcement_id from ingested where source_id=$1 and announcement_id is not null",
        [sourceId],
      )
    ).rows;
    for (const row of rows) createdPosts.push(String(row.announcement_id));
  }

  it("создаёт pending_review, пишет курсор и дедупит повтор", async () => {
    const suffix = randomUUID().slice(0, 8);
    const groupId = "vk-run-" + suffix;
    const localGroup = vkGroup.parse({
      ...group,
      id: 800000 + Math.floor(Math.random() * 100000),
      screen_name: groupId,
    });
    const owner = -localGroup.id;
    const posts = [
      { ...photoPost, owner_id: owner, id: 42 },
      { ...textPost, owner_id: owner, id: 41 },
      { ...adsPost, owner_id: owner, id: 46 },
      { ...emptyPost, owner_id: owner, id: 49 },
    ].map((post) => vkWallPost.parse(post));
    const client = fakeClient({
      groups: { [groupId]: localGroup },
      walls: { [localGroup.id]: posts },
    });
    const cfg: VkConfig = { token: "test-token", groupIds: [groupId] };

    const first = await runVkIngest(c, {
      config: cfg,
      authorId: INGEST_AUTHOR_ID,
      client,
      log: () => {},
    });
    expect(first.perSource[0]).toMatchObject({
      groupId,
      fetched: 4,
      created: 2,
      duplicate: 0,
      skipped: 2,
    });
    const sourceId = await trackSource(String(localGroup.id));
    expect(sourceId).toBeTruthy();
    await trackPosts(sourceId!);

    const source = (
      await c.query(
        "select cursor, last_error, title from sources where id=$1",
        [sourceId],
      )
    ).rows[0];
    expect(source.last_error).toBeNull();
    expect(source.title).toBe(localGroup.name);
    expect(source.cursor).toBe("1700001200:49");

    const ads = (
      await c.query(
        `select a.status, a.category, a.template, a.source_url
         from announcements a
         join ingested i on i.announcement_id=a.id
         where i.source_id=$1
         order by a.created`,
        [sourceId],
      )
    ).rows;
    expect(ads).toHaveLength(2);
    expect(ads.every((row) => row.status === "pending_review")).toBe(true);
    expect(ads.every((row) => row.category === "news")).toBe(true);
    expect(ads.map((row) => row.template).sort()).toEqual(["photo", "txt"]);

    await c.query("update sources set cursor=$2 where id=$1", [
      sourceId,
      "1700000400:41",
    ]);
    const second = await runVkIngest(c, {
      config: cfg,
      authorId: INGEST_AUTHOR_ID,
      client,
      log: () => {},
    });
    expect(client.collectCalls[1]).toMatchObject({ since: 1700000400 });
    expect(second.perSource[0]).toMatchObject({
      fetched: 4,
      created: 0,
      duplicate: 2,
      skipped: 2,
    });
    const count = (
      await c.query(
        "select count(*)::int as n from ingested where source_id=$1",
        [sourceId],
      )
    ).rows[0].n;
    expect(count).toBe(2);
  });

  it("dryRun не пишет источники и объявления", async () => {
    const suffix = randomUUID().slice(0, 8);
    const groupId = "vk-dry-" + suffix;
    const localGroup = vkGroup.parse({
      ...group,
      id: 700000 + Math.floor(Math.random() * 100000),
      screen_name: groupId,
    });
    const client = fakeClient({
      groups: { [groupId]: localGroup },
      walls: {
        [localGroup.id]: [
          vkWallPost.parse({
            ...textPost,
            owner_id: -localGroup.id,
          }),
        ],
      },
    });
    const beforeSources = (
      await c.query("select count(*)::int as n from sources")
    ).rows[0].n;
    const beforePosts = (
      await c.query("select count(*)::int as n from announcements")
    ).rows[0].n;
    const summary = await runVkIngest(c, {
      config: { token: "test-token", groupIds: [groupId] },
      authorId: INGEST_AUTHOR_ID,
      client,
      dryRun: true,
    });
    expect(summary.perSource[0]).toMatchObject({
      fetched: 1,
      created: 1,
      duplicate: 0,
      skipped: 0,
    });
    const afterSources = (
      await c.query("select count(*)::int as n from sources")
    ).rows[0].n;
    const afterPosts = (
      await c.query("select count(*)::int as n from announcements")
    ).rows[0].n;
    expect(afterSources).toBe(beforeSources);
    expect(afterPosts).toBe(beforePosts);
    const stored = await trackSource(String(localGroup.id));
    expect(stored).toBeUndefined();
  });

  it("сохраняет last_error и продолжает следующий паблик", async () => {
    const suffix = randomUUID().slice(0, 8);
    const badId = "vk-bad-" + suffix;
    const goodId = "vk-good-" + suffix;
    const badGroup = vkGroup.parse({
      ...group,
      id: 600000 + Math.floor(Math.random() * 100000),
      screen_name: badId,
      name: "Сломанный паблик",
    });
    const goodGroup = vkGroup.parse({
      ...group,
      id: 500000 + Math.floor(Math.random() * 100000),
      screen_name: goodId,
      name: "Живой паблик",
    });
    const client = fakeClient({
      groups: { [badId]: badGroup, [goodId]: goodGroup },
      walls: {
        [goodGroup.id]: [
          vkWallPost.parse({ ...textPost, owner_id: -goodGroup.id }),
        ],
      },
    });
    const original = client.wallCollect.bind(client);
    client.wallCollect = async (params) => {
      if (params.ownerId === -badGroup.id) throw new Error("vk down");
      return original(params);
    };
    const summary = await runVkIngest(c, {
      config: { token: "test-token", groupIds: [badId, goodId] },
      authorId: INGEST_AUTHOR_ID,
      client,
    });
    expect(summary.perSource[0]).toMatchObject({
      groupId: badId,
      error: "vk down",
    });
    expect(summary.perSource[1]).toMatchObject({
      groupId: goodId,
      created: 1,
    });
    const badSource = await trackSource(String(badGroup.id));
    const goodSource = await trackSource(String(goodGroup.id));
    await trackPosts(goodSource!);
    const bad = (
      await c.query("select last_error, cursor from sources where id=$1", [
        badSource,
      ])
    ).rows[0];
    expect(bad.last_error).toBe("vk down");
    expect(bad.cursor).toBeNull();
    const good = (
      await c.query("select last_error, cursor from sources where id=$1", [
        goodSource,
      ])
    ).rows[0];
    expect(good.last_error).toBeNull();
    expect(good.cursor).toBe("1700000400:41");
  });
});
