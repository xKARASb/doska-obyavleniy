import { test, expect, type Page } from "@playwright/test";
import { Client } from "pg";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { password } from "../../src/server/security";
import { blank } from "../../src/model";
process.loadEnvFile(".env.local");
const local = "@qa.invalid";
const code = randomUUID(),
  admin = code + "admin" + local,
  secret = randomUUID();
const db = new Client({ connectionString: process.env.OWNER_URL });
const login = async (p: Page, email: string) => {
  await p.goto("/auth");
  await p.locator("[name=email]").fill(email);
  await p.locator("[name=password]").fill(secret);
  await p.getByRole("button", { name: "Войти" }).click();
  await expect(p).toHaveURL(/profile$/);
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
  const ids = (
    await db.query(
      "select id from profiles where right(email,11)=$1 and left(email,36)=$2",
      [local, code],
    )
  ).rows.map((r) => r.id);
  const posts = "select id from announcements where author=any($1)";
  for (const table of ["reports", "favorites", "views"])
    await db.query("delete from " + table + " where post in (" + posts + ")", [
      ids,
    ]);
  await db.query("delete from audit where actor=any($1)", [ids]);
  await db.query("delete from announcements where author=any($1)", [ids]);
  await db.query("delete from assets where owner=any($1)", [ids]);
  await db.query("delete from profiles where id=any($1)", [ids]);
  await db.end();
});
for (const mobile of [false, true])
  test(
    "Публикация и модерация " + (mobile ? "телефон" : "ПК"),
    async ({ page: p, browser }) => {
      const email = code + String(mobile) + local;
      const title = "Куплю калькулятор " + (mobile ? "М" : "Д");
      if (mobile) await p.setViewportSize({ width: 390, height: 844 });
      const btn = (name: string) =>
        p.getByRole("button", { name, exact: true });
      await p.goto("/auth?mode=register");
      await p.locator("[name=name]").fill("Студент QA");
      await p.locator("[name=email]").fill(email);
      await p.locator("[name=password]").fill(secret);
      await btn("Зарегистрироваться").click();
      await expect(p.getByRole("status")).toContainText("mail.txt");
      const url = readFileSync(".local/mail.txt", "utf8")
        .split("\n")
        .find((l) => l.startsWith(email))!
        .split(" ")
        .at(-1)!;
      await p.goto(url);
      await btn("Подтвердить почту").click();
      await expect(p.getByRole("status")).toContainText("Готово");
      await login(p, email);
      await p.goto("/create");
      await p.getByLabel("Заголовок").fill(title);
      await p
        .getByLabel("Описание")
        .fill("Заберу после пар у главного корпуса.");
      await p.getByLabel("Скрыть имя").check();
      await p
        .getByRole("combobox", { name: "Шаблон", exact: true })
        .selectOption("photo");
      if (mobile) await btn("Графика").click();
      await p.locator("input[type=file]").setInputFiles("public/art/g34.webp");
      await expect(btn("Фото 1")).toBeVisible();
      await btn("Учебники").click();
      await btn("Добавить").click();
      await expect(btn("Фото 2")).toBeVisible();
      await expect(p.getByText("Черновик сохранён")).toBeVisible();
      await p.reload();
      await expect(p.getByLabel("Заголовок")).toHaveValue(title);
      if (mobile) await btn("Вид").click();
      await expect(p.locator(".t-photo")).toContainText(title);
      if (!mobile)
        await p.screenshot({ path: "docs/editor.png", fullPage: true });
      const id = p.url().split("/").at(-2)!;
      const post = "/announcement/" + id;
      const other = await browser.newPage({
        baseURL: "http://127.0.0.1:3000",
        viewport: p.viewportSize()!,
      });
      const photo = await p.locator(".t-photo img").first().getAttribute("src");
      expect(photo).toMatch(/^\/media\//);
      expect((await other.request.get(photo!)).status()).toBe(404);
      expect((await other.goto(post))?.status()).toBe(404);
      await expect(other.locator("body")).not.toContainText(title);
      const api = (page: Page, d: object) =>
        page.request.post("/api", {
          data: d,
          headers: { origin: "http://127.0.0.1:3000" },
        });
      expect(
        (await api(p, { action: "user", id, role: "admin", days: 1 })).status(),
      ).toBe(403);
      expect(
        (await api(p, { action: "moderate.approve", id, version: 1 })).status(),
      ).toBe(403);
      await p.getByRole("checkbox", { name: /Согласен/ }).check();
      await btn("На модерацию").click();
      await expect(p).toHaveURL(new RegExp(id + "$"));
      await expect(p.locator("main")).toContainText("На проверке");
      await login(other, admin);
      await other.goto("/admin/announcements");
      if (!mobile)
        await other.screenshot({ path: "docs/moderation.png", fullPage: true });
      await other
        .locator(".record")
        .filter({ hasText: title })
        .getByText("Одобрить")
        .click();
      await expect(other.locator("main")).not.toContainText(title);
      await p.goto("/search?q=" + encodeURIComponent(title));
      await expect(p.locator('a.ad[href="' + post + '"]')).toBeVisible();
      const guest = await browser.newPage({
        baseURL: "http://127.0.0.1:3000",
        viewport: p.viewportSize()!,
      });
      const resp = await guest.goto(post);
      const html = await resp!.text();
      expect(html).not.toContain(email);
      expect(html).not.toContain("Студент QA");
      await expect(guest.locator("main")).toContainText("Аноним");
      expect((await guest.request.get(photo!)).status()).toBe(200);
      await guest.close();
      await other.goto(post);
      await other.getByText("В избранное", { exact: true }).click();
      await expect(other.getByText("Убрать из избранного")).toBeVisible();
      await other.goto("/favorites");
      await expect(other.locator('a.ad[href="' + post + '"]')).toBeVisible();
      await other.goto(post);
      await other.getByText("Пожаловаться").click();
      await other.locator("textarea").fill("Проверка жалоб");
      await other.getByText("Отправить жалобу").click();
      await expect(other.getByRole("status")).toContainText("отправлена");
      await other.goto("/admin/reports");
      await other
        .locator(".record")
        .filter({ hasText: title })
        .getByText("Отметить рассмотренной")
        .click();
      await expect(
        other.locator(".record").filter({ hasText: title }),
      ).toContainText("Рассмотрена");
      await other.close();
      await p.goto(post + "/edit");
      await p.getByLabel("Заголовок").fill(title + " 2");
      await p.getByRole("checkbox", { name: /Согласен/ }).check();
      await btn("На модерацию").click();
      await expect(p).toHaveURL(new RegExp(id + "$"));
      await btn("В архив").click();
      await expect(p.locator("main")).toContainText("В архиве");
      p.once("dialog", (d) => d.accept());
      await btn("Удалить").click();
      await expect(p).toHaveURL(/profile\/announcements/);
    },
  );
test("SQL и API", async ({ page }) => {
  const c = new Client({ connectionString: process.env.DATABASE_URL });
  await c.connect();
  try {
    expect(
      (await c.query("select * from announcements where status='draft'"))
        .rowCount,
    ).toBe(0);
    await expect(
      c.query("update profiles set role='admin' where email=$1", [admin]),
    ).rejects.toMatchObject({ code: "42501" });
    await expect(
      c.query(
        "insert into announcements(id,author,title,filename,category,description,contact,template,design_config,status,currency,anonymous,tags) select gen_random_uuid(),id,'a','a','other','','','print','{}','published','₽',false,'' from profiles where email=$1",
        [admin],
      ),
    ).rejects.toMatchObject({ code: "42501" });
  } finally {
    await c.end();
  }
  await login(page, admin);
  const headers = { origin: "http://127.0.0.1:3000" };
  expect(
    (
      await page.request.post("/api", {
        headers,
        data: Buffer.from("bad file"),
      })
    ).status(),
  ).toBe(415);
  expect(
    (
      await page.request.post("/api", {
        headers,
        data: {
          action: "draft",
          ...blank("20060000-0000-4000-8000-000000000001"),
        },
      })
    ).status(),
  ).toBe(403);
  expect(
    (await page.request.post("/api", { data: { action: "logout" } })).status(),
  ).toBe(403);
  for (const path of [
    "/admin",
    "/admin/categories",
    "/admin/assets",
    "/admin/sources",
    "/admin/users",
    "/profile/settings",
    "/profile/drafts",
    "/favorites",
  ]) {
    await page.goto(path);
    await expect(page.locator("main h1")).toBeVisible();
  }
});
test("Права, настройки и восстановление доступа", async ({ page }) => {
  const email = code + "reset" + local;
  const id = (
    await db.query(
      "insert into profiles(name,email,password,verified) values('Тест',$1,$2,true) returning id",
      [email, await password(secret)],
    )
  ).rows[0].id;
  const headers = { origin: "http://127.0.0.1:3000" };
  const op = async (action: string, data: object = {}, status = 200) => {
    const res = await page.request.post("/api", {
      headers,
      data: { action, ...data },
    });
    expect(res.status(), await res.text()).toBe(status);
  };
  await login(page, admin);
  await op("user", { id, role: "moderator", days: 1 });
  await op("login", { email, password: secret }, 403);
  await op("user", { id, role: "moderator", days: 0 });
  const category = {
    slug: "qa-" + code,
    name: "QA " + code,
    position: 999,
    parent: "market",
    active: true,
  };
  try {
    await op("category", category);
    await op("category", { ...category, active: false });
    await op("logout");
    await op("login", { email, password: secret });
    await op("category", category, 403);
    await op("profile", {
      name: "Модератор",
      avatar: null,
      anonymous: true,
      contact: "qa",
    });
    await op("logout");
    await op("forgot", { email });
    const link = readFileSync(".local/mail.txt", "utf8")
      .split("\n")
      .find((l) => l.startsWith(email))!
      .split(" ")
      .at(-1)!;
    const reset = { password: randomUUID(), code: new URL(link).hash.slice(1) };
    await op("reset", reset);
    await op("reset", reset, 410);
    await op("login", { email, password: secret }, 401);
    await op("login", { email, password: reset.password });
    expect((await page.request.get("/admin/users")).status()).toBe(404);
    expect((await page.request.get("/admin/reports")).status()).toBe(200);
    expect((await page.request.get("/admin/sources")).status()).toBe(200);
  } finally {
    await db.query("delete from categories where slug=$1", [category.slug]);
  }
});
test("Очередь модерации: фильтр ingest и бейджи VK/TG", async ({ page }) => {
  const vkTitle = "Импорт VK " + code;
  const tgTitle = "Импорт TG " + code;
  const vkId = randomUUID();
  const tgId = randomUUID();
  const design = {
    palette: "auto",
    size: "auto",
    position: "auto",
    accent: "",
  };
  const author = (
    await db.query("select id from profiles where email=$1", [admin])
  ).rows[0].id;
  const vkSource = (
    await db.query(
      "insert into sources(kind,external_id,title) values('vk',$1,'QA VK') returning id",
      ["qa-vk-" + code],
    )
  ).rows[0].id;
  const tgSource = (
    await db.query(
      "insert into sources(kind,external_id,title) values('tg',$1,'QA TG') returning id",
      ["qa-tg-" + code],
    )
  ).rows[0].id;
  try {
    await db.query(
      `insert into announcements(id,author,title,filename,category,description,contact,template,design_config,status,currency,anonymous,tags)
       values($1,$2,$3,'VK.EXE','news','vk','','txt',$4,'pending_review','₽',false,''),
              ($5,$2,$6,'TG.EXE','news','tg','','txt',$4,'pending_review','₽',false,'')`,
      [vkId, author, vkTitle, design, tgId, tgTitle],
    );
    await db.query(
      "insert into ingested(source_id,external_post_id,announcement_id) values($1,$2,$3),($4,$5,$6)",
      [vkSource, "vk-1", vkId, tgSource, "tg-1", tgId],
    );
    await login(page, admin);
    await page.goto("/admin/announcements");
    await expect(page.getByLabel("Откуда")).toHaveValue("all");
    const vkRow = page.locator(".record").filter({ hasText: vkTitle });
    const tgRow = page.locator(".record").filter({ hasText: tgTitle });
    await expect(vkRow.locator(".src")).toHaveText("VK");
    await expect(tgRow.locator(".src")).toHaveText("TG");
    await expect(vkRow.locator(".tpl")).toHaveText("Блокнот");
    await expect(vkRow.locator(".moderation-preview .ad")).toBeVisible();
    await expect(vkRow.locator(".moderation-preview summary")).toContainText(
      "Блокнот",
    );
    await expect(
      page
        .locator(".record")
        .filter({ hasText: "Ведущий квиза" })
        .locator(".src"),
    ).toHaveCount(0);
    await expect(vkRow.getByText("Одобрить")).toBeVisible();
    await page.goto("/admin/announcements?from=ingest");
    await expect(page.getByLabel("Откуда")).toHaveValue("ingest");
    await expect(
      page.locator(".record").filter({ hasText: vkTitle }),
    ).toBeVisible();
    await expect(
      page.locator(".record").filter({ hasText: tgTitle }),
    ).toBeVisible();
    await expect(
      page.locator(".record").filter({ hasText: "Ведущий квиза" }),
    ).toHaveCount(0);
    await page.goto("/admin/announcements?from=users");
    await expect(page.getByLabel("Откуда")).toHaveValue("users");
    await expect(
      page.locator(".record").filter({ hasText: "Ведущий квиза" }),
    ).toBeVisible();
    await expect(
      page.locator(".record").filter({ hasText: vkTitle }),
    ).toHaveCount(0);
    await page.getByLabel("Откуда").selectOption("ingest");
    await page.getByRole("button", { name: "Найти" }).click();
    await expect(page).toHaveURL(/from=ingest/);
    await expect(
      page.locator(".record").filter({ hasText: vkTitle }),
    ).toBeVisible();
  } finally {
    await db.query("delete from ingested where source_id=any($1)", [
      [vkSource, tgSource],
    ]);
    await db.query("delete from announcements where id=any($1)", [
      [vkId, tgId],
    ]);
    await db.query("delete from sources where id=any($1)", [
      [vkSource, tgSource],
    ]);
  }
});
