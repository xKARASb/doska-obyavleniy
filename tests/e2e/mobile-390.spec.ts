import { test, expect, type Locator, type Page } from "@playwright/test";
import { Client } from "pg";
import { randomUUID } from "node:crypto";
import { password } from "../../src/server/security";

process.loadEnvFile(".env.local");

const local = "@qa.invalid";
const code = randomUUID();
const admin = code + "admin" + local;
const secret = randomUUID();
const db = new Client({ connectionString: process.env.OWNER_URL });
const detail = "/announcement/20060000-0000-4000-8000-000000000001";

const login = async (p: Page, email: string) => {
  await p.goto("/auth");
  await p.locator("[name=email]").fill(email);
  await p.locator("[name=password]").fill(secret);
  await p.getByRole("button", { name: "Войти" }).click();
  await expect(p).toHaveURL(/profile$/);
};

const hit = async (loc: Locator, label: string) => {
  const n = await loc.count();
  expect(n, label).toBeGreaterThan(0);
  for (let i = 0; i < n; i++) {
    const box = await loc.nth(i).boundingBox();
    expect(box, label + " " + i).toBeTruthy();
    expect(box!.width, label + " width " + i).toBeGreaterThanOrEqual(44);
    expect(box!.height, label + " height " + i).toBeGreaterThanOrEqual(44);
  }
};

const noDocScroll = async (p: Page, path: string) => {
  const overflow = await p.evaluate(
    () => document.documentElement.scrollWidth > innerWidth,
  );
  expect(overflow, path).toBe(false);
};

const chrome = async (p: Page, path: string) => {
  await noDocScroll(p, path);
  await hit(p.locator("header > .bar .btn"), path + " header");
  await hit(p.locator("nav a.create"), path + " + Подать");
  await hit(p.locator('[aria-label="Закрыть"]'), path + " close");
  const paging = p.locator(".paging a");
  if (await paging.count()) await hit(paging, path + " paging");
};

test.beforeAll(async () => {
  if (
    !process.env.OWNER_URL?.includes("@127.0.0.1:55439/") ||
    process.env.LOCAL_MAIL !== "1"
  )
    throw Error("Local database required");
  await db.connect();
  await db.query(
    "insert into profiles(name,email,password,role,verified) values('Тест', $1,$2,'admin',true)",
    [admin, await password(secret)],
  );
});

test.afterAll(async () => {
  await db.query("delete from profiles where email=$1", [admin]);
  await db.end();
});

test("390: нет горизонтального скролла и цели ≥44px", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });

  for (const path of ["/", "/?page=2", detail, "/search", "/auth"]) {
    await page.goto(path);
    await chrome(page, path);
  }

  await login(page, admin);
  for (const path of [
    "/create",
    "/profile",
    "/admin",
    "/admin/announcements",
    "/admin/reports",
    "/admin/sources",
    "/admin/users",
    "/admin/categories",
    "/admin/assets",
  ]) {
    await page.goto(path);
    await expect(page).not.toHaveURL(/\/auth/);
    await chrome(page, path);
  }
});
