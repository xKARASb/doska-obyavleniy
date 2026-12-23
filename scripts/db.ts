import { Client } from "pg";
import { readFileSync, existsSync } from "node:fs";
import { seed } from "./seed";
import { password } from "../src/server/security";
import { z } from "zod";
if (existsSync(".env.local")) process.loadEnvFile(".env.local");
if (!process.env.OWNER_URL) throw Error("OWNER_URL missing");
const c = new Client({ connectionString: process.env.OWNER_URL });
await c.connect();
try {
  await c.query("begin");
  await c.query("select pg_advisory_xact_lock(2006)");
  switch (process.argv[2]) {
    case "migrate":
      await c.query(
        "create table if not exists migrations(id text primary key)",
      );
      if (
        (
          await c.query(
            "insert into migrations values('001') on conflict do nothing",
          )
        ).rowCount
      )
        await c.query(readFileSync("db/001.sql", "utf8"));
      if (
        (
          await c.query(
            "insert into migrations values('002') on conflict do nothing",
          )
        ).rowCount
      )
        await c.query(readFileSync("db/002.sql", "utf8"));
      if (
        (
          await c.query(
            "insert into migrations values('003') on conflict do nothing",
          )
        ).rowCount
      )
        await c.query(readFileSync("db/003.sql", "utf8"));
      if (
        (
          await c.query(
            "insert into migrations values('004') on conflict do nothing",
          )
        ).rowCount
      )
        await c.query(readFileSync("db/004.sql", "utf8"));
      if (
        (
          await c.query(
            "insert into migrations values('005') on conflict do nothing",
          )
        ).rowCount
      )
        await c.query(readFileSync("db/005.sql", "utf8"));
      if (
        (
          await c.query(
            "insert into migrations values('006') on conflict do nothing",
          )
        ).rowCount
      )
        await c.query(readFileSync("db/006.sql", "utf8"));
      break;
    case "catalog":
      await seed(c, false);
      break;
    case "seed":
      await seed(c);
      break;
    case "admin":
      await c.query(
        "insert into profiles(name,email,password,role,verified) values('Администратор',$1,$2,'admin',true)",
        [
          z.email().parse(process.env.ADMIN_EMAIL).toLowerCase(),
          await password(z.string().min(12).parse(process.env.ADMIN_PASSWORD)),
        ],
      );
      break;
    default:
      throw Error("unknown command");
  }
  await c.query("commit");
} finally {
  await c.end();
}
