import { test, expect } from "@playwright/test";
import sharp from "sharp";

const slots = [
  "print",
  "friend",
  "pro",
  "alert",
  "time",
  "cars",
  "job",
  "paper",
  "delivery",
  "lots",
  "course",
] as const;

test("Главная 1440: полоса PDF из 11 окон", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForFunction(() =>
    [...document.images].every((img) => img.complete),
  );

  const ads = page.locator(".wall .ad");
  await expect(ads).toHaveCount(11);
  for (const ad of await ads.all()) await expect(ad).toBeVisible();

  const rows = page.locator(".wall .row");
  await expect(rows).toHaveCount(5);
  expect(
    await rows.evaluateAll((els) =>
      els.map((row) => row.querySelectorAll(".ad").length),
    ),
  ).toEqual([2, 3, 3, 2, 1]);
  expect(
    await ads.evaluateAll((els) =>
      els.map((el) =>
        [...el.classList].find((name) => name.startsWith("t-"))?.slice(2),
      ),
    ),
  ).toEqual([...slots]);

  const stamp = page.locator(".stamp");
  await expect(stamp).toBeVisible();
  await expect(stamp.locator(".url")).toHaveText("WWW.STUDSPACE.PNZGU.RU/NEWS");

  const target = await sharp("docs/reference/wall-target.png").metadata();
  expect(target.width).toBeGreaterThan(0);
  expect(target.height).toBeGreaterThan(0);
  const targetAspect = target.width! / target.height!;
  const shell = await page.locator(".shell").boundingBox();
  expect(shell).toBeTruthy();
  const aspect = shell!.width / shell!.height;
  expect(Math.abs(aspect - targetAspect) / targetAspect).toBeLessThan(0.08);
});
