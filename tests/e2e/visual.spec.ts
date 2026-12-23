import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
test("Поиск и доступность", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("response", (r) => {
    if (r.status() >= 400) errors.push(r.url());
  });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await expect(page.locator(".skip")).toBeAttached();
  await page.keyboard.press("Tab");
  await expect(page.locator(".skip")).toBeFocused();
  await page.keyboard.press("Enter");
  await page.evaluate(() => document.fonts.ready);
  for (const width of [320, 390, 430, 595, 768, 1024, 1280, 1440, 1920]) {
    await page.setViewportSize({ width, height: width === 1440 ? 1000 : 842 });
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(100);
    const metrics = await page.evaluate(() => ({
      overflow: document.documentElement.scrollWidth > innerWidth,
      motion: getComputedStyle(document.querySelector("button")!)
        .transitionDuration,
      broken: [...document.images].filter((e) => e.complete && !e.naturalWidth)
        .length,
    }));
    expect
      .soft(metrics, String(width))
      .toEqual({ overflow: false, motion: "0s", broken: 0 });
    if ([390, 595, 1440].includes(width))
      await page.screenshot({
        path: "docs/wall-" + width + ".png",
        fullPage: true,
      });
  }
  await page.locator(".hide-ad").first().click();
  await page.locator(".restore").click();
  await expect(page.locator(".ad")).toHaveCount(11);
  await page.setViewportSize({ width: 1280, height: 840 });
  for (const path of [
    "/",
    "/auth",
    "/search",
    "/announcement/20060000-0000-4000-8000-000000000001",
  ]) {
    await page.goto(path);
    const violations = (
      await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
        .analyze()
    ).violations;
    for (const v of violations)
      console.log(
        path,
        v.id,
        v.nodes
          .slice(0, 4)
          .map((n) => n.target + " " + n.failureSummary?.slice(0, 120)),
      );
    expect.soft(violations.map((v) => v.id)).toEqual([]);
  }
  await page.screenshot({ path: "docs/detail.png", fullPage: true });
  await page.getByLabel("Быстрый поиск").fill("чертежам");
  await page.getByLabel("Быстрый поиск").press("Enter");
  await expect(page.locator(".ad")).toHaveCount(1);
  await page.locator(".ad").click();
  await expect(page.locator("main h2")).toContainText("3D-печать");
  await page.goBack();
  await expect(page.locator("[name=q]").last()).toHaveValue("чертежам");
  await page.goto("/category/market?price=yes&sort=popular");
  await expect(page.locator(".ad").first()).toBeVisible();
  await page.goto("/search?q=совсемнетакоготекста");
  await expect(
    page.getByText("Ничего не найдено", { exact: false }),
  ).toBeVisible();
  expect(errors).toEqual([]);
});
