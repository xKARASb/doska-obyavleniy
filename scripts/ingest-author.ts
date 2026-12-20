import { Client } from "pg";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

export const INGEST_AUTHOR_EMAIL = "ingest@example.invalid";
export const INGEST_AUTHOR_NAME = "Новости ФВТ";
export const INGEST_AUTHOR_ID = "20060000-0000-4000-8000-00000000aa02";

type Queryable = {
  query: Client["query"];
};

export async function ensureIngestAuthor(c: Queryable) {
  const existing = await c.query("select id from profiles where email=$1", [
    INGEST_AUTHOR_EMAIL,
  ]);
  if (existing.rowCount) {
    await c.query(
      "update profiles set name=$2,password='!',verified=true,unlimited_posts=true,role='user' where email=$1",
      [INGEST_AUTHOR_EMAIL, INGEST_AUTHOR_NAME],
    );
    return existing.rows[0].id as string;
  }
  const inserted = await c.query(
    "insert into profiles(id,name,email,password,verified,role,unlimited_posts) values($1,$2,$3,'!',true,'user',true) returning id",
    [INGEST_AUTHOR_ID, INGEST_AUTHOR_NAME, INGEST_AUTHOR_EMAIL],
  );
  return inserted.rows[0].id as string;
}

async function main() {
  if (existsSync(".env.local")) process.loadEnvFile(".env.local");
  if (!process.env.OWNER_URL) throw Error("OWNER_URL missing");
  const c = new Client({ connectionString: process.env.OWNER_URL });
  await c.connect();
  try {
    await c.query("begin");
    await c.query("select pg_advisory_xact_lock(2006)");
    const id = await ensureIngestAuthor(c);
    await c.query("commit");
    console.log(id);
  } catch (e) {
    await c.query("rollback");
    throw e;
  } finally {
    await c.end();
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
)
  await main();
