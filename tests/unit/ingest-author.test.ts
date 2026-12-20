import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { existsSync } from "node:fs";
import { Client } from "pg";
import {
  ensureIngestAuthor,
  INGEST_AUTHOR_EMAIL,
  INGEST_AUTHOR_ID,
  INGEST_AUTHOR_NAME,
} from "../../scripts/ingest-author";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");
const url = process.env.OWNER_URL;

describe("Служебный автор ingest", () => {
  it("держит стабильные реквизиты профиля", () => {
    expect(INGEST_AUTHOR_NAME).toBe("Новости ФВТ");
    expect(INGEST_AUTHOR_EMAIL).toBe("ingest@example.invalid");
    expect(INGEST_AUTHOR_ID).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
    );
  });
});

describe.skipIf(!url)("ensureIngestAuthor", () => {
  const c = new Client({ connectionString: url });
  beforeAll(async () => {
    await c.connect();
  });
  afterAll(async () => {
    await c.end();
  });
  it("создаёт verified non-loginable профиль и повторно возвращает тот же UUID", async () => {
    const first = await ensureIngestAuthor(c);
    const second = await ensureIngestAuthor(c);
    expect(second).toBe(first);
    const row = (
      await c.query(
        "select id,name,email,password,verified,role,unlimited_posts from profiles where email=$1",
        [INGEST_AUTHOR_EMAIL],
      )
    ).rows[0];
    expect(row).toMatchObject({
      id: first,
      name: INGEST_AUTHOR_NAME,
      email: INGEST_AUTHOR_EMAIL,
      password: "!",
      verified: true,
      role: "user",
      unlimited_posts: true,
    });
    const loginable = await c.query(
      "select 1 from profiles where email=$1 and password<>'!'",
      [INGEST_AUTHOR_EMAIL],
    );
    expect(loginable.rowCount).toBe(0);
  });
  it("восстанавливает флаги, если профиль уже есть", async () => {
    await ensureIngestAuthor(c);
    await c.query(
      "update profiles set name='tmp',password='x',verified=false,unlimited_posts=false,role='admin' where email=$1",
      [INGEST_AUTHOR_EMAIL],
    );
    const id = await ensureIngestAuthor(c);
    const row = (
      await c.query(
        "select id,name,password,verified,role,unlimited_posts from profiles where email=$1",
        [INGEST_AUTHOR_EMAIL],
      )
    ).rows[0];
    expect(row).toMatchObject({
      id,
      name: INGEST_AUTHOR_NAME,
      password: "!",
      verified: true,
      role: "user",
      unlimited_posts: true,
    });
  });
});
