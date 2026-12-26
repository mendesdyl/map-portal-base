import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { editLayer, openApp, prepare, state } from "./helpers";

// Fixed clock: today is 2026-12-14.
const OWN = "level";
const OWN_TITLE = "Sea level anomaly";
const LAG = "sst-mur"; // its backup is taken away below
const LAG_TITLE = "Sea surface temperature, daily 1 km";

const mockLatest = (page: Page) =>
  page.route("**/snapshots/latest.json", (route) =>
    route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        generated: "2026-12-14T00:00:00Z",
        layers: { [OWN]: { latest: "2026-12-09" }, [LAG]: { latest: "2026-12-08" } },
      }),
    }),
  );

/** Tiles of OWN for 10 Dec or later, and of LAG for 9 Dec or later, fail from now on. */
const failTiles = (page: Page) =>
  page.route(/\/(Test_Sea_Level|GHRSST_L4_MUR_Sea_Surface_Temperature)\/default\//, (route) => {
    const u = route.request().url();
    return /Sea_Level\/default\/2026-12-1\d|MUR\S+\/default\/2026-12-(09|1\d)/.test(u)
      ? route.fulfill({ status: 404, headers: { "access-control-allow-origin": "*" }, body: "" })
      : route.fallback();
  });

const notice = (page: Page) => page.locator("mp-nodata-notice");
const settled = (page: Page) =>
  page.waitForFunction(() => {
    const el = document
      .querySelector("mp-app")
      ?.shadowRoot?.querySelector("mp-nodata-notice")
      ?.shadowRoot?.querySelector(".notice");
    return Boolean(el) && el!.getAnimations().length === 0;
  });
/** Open at 9 Dec (the layer's latest day), fail the tiles, step to 10 Dec: the tile failure raises the notice. */
async function failOnNextDay(page: Page) {
  await mockLatest(page);
  await openApp(page, `?d=2026-12-09&l=${OWN}`);
  await failTiles(page);
  await page.getByRole("button", { name: "Next date" }).click();
  await expect(notice(page).getByRole("status")).toContainText(`${OWN_TITLE} has no data for 10 Dec 2026.`);
  await settled(page);
}

test.describe("no-data notice", () => {
  test.beforeEach(async ({ page }) => {
    await page.clock.install({ time: new Date("2026-12-14T12:00:00Z") });
    await prepare(page);
    await editLayer(page, "gridded", LAG, (layer) => {
      delete layer.fallbacks;
    });
  });

  test("a failed date shows one notice above the date bar; Jump moves to the last day", async ({ page }) => {
    await failOnNextDay(page);
    await expect(page.locator("mp-status")).not.toContainText("No data for");
    await expect(notice(page).locator(".notice")).toHaveCount(1);
    const n = await notice(page).locator(".notice").boundingBox();
    const bar = await page.locator("mp-datebar").boundingBox();
    expect(n!.y + n!.height).toBeLessThanOrEqual(bar!.y + 1);
    expect(bar!.y - (n!.y + n!.height)).toBeLessThan(24);
    const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
    expect(axe.violations.filter((v) => ["serious", "critical"].includes(v.impact ?? ""))).toEqual([]);
    expect((await state(page)).when.end).toBe("2026-12-10"); // never moved by itself
    const jump = notice(page).getByRole("button", { name: /^Jump to 9 Dec 2026/ });
    await expect(jump).toContainText("Jump to 9 Dec 2026");
    await jump.click();
    expect((await state(page)).when.end).toBe("2026-12-09");
    await expect.poll(() => page.url()).toContain("d=2026-12-09");
    await expect(notice(page).locator(".notice")).toHaveCount(0);
  });

  test("dismiss closes it", async ({ page }) => {
    await failOnNextDay(page);
    await notice(page)
      .getByRole("button", { name: /^Dismiss/ })
      .click();
    await expect(notice(page).locator(".notice")).toHaveCount(0);
    expect((await state(page)).when.end).toBe("2026-12-10");
  });

  test("its buttons stay together, with the cross at the end", async ({ page }) => {
    await failOnNextDay(page);
    for (const width of [320, 375, 440, 900]) {
      await page.setViewportSize({ width, height: 740 });
      await settled(page); // the map asks for other tiles, and until they fail there is nothing to say
      await expect(notice(page).locator(".notice")).toHaveCount(1);
      const [fromEnd, belowTop, aboveBottom] = await notice(page)
        .locator(".notice")
        .evaluate((e) => {
          const box = (at: string) => e.querySelector(at)!.getBoundingClientRect();
          const [jump, cross] = [box(".jump"), box(".dismiss")];
          const middle = cross.y + cross.height / 2;
          return [e.getBoundingClientRect().right - cross.right, middle - jump.top, jump.bottom - middle];
        });
      expect(fromEnd, `${width}: from the cross to the edge`).toBeLessThan(12);
      expect(belowTop, `${width}: on the line of the button`).toBeGreaterThan(0);
      expect(aboveBottom, `${width}: on the line of the button`).toBeGreaterThan(0);
    }
  });

  test("it bounces on appearance (not on re-render) and stays still with reduced motion", async ({
    page,
  }) => {
    await mockLatest(page);
    await openApp(page, `?d=2026-12-09&l=${OWN}`);
    await failTiles(page);
    await page.getByRole("button", { name: "Next date" }).click();
    const el = notice(page).locator(".notice");
    await expect(el).toHaveCount(1);
    const name = await el.evaluate((e) => getComputedStyle(e).animationName);
    expect(name).toBe("dock-bounce");
    await settled(page);
    expect(await el.evaluate((e) => e.getAnimations().length)).toBe(0);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expect(el).toHaveCSS("animation-duration", "0s"); // once the browser has told the portal
  });

  test("turning on a layer whose newest data is older shows the same notice, once", async ({ page }) => {
    await mockLatest(page);
    await openApp(page, `?d=2026-12-12&l=${OWN}`);
    await failTiles(page);
    const rail = page.getByRole("button", { name: "Layers", exact: true });
    if ((await rail.getAttribute("aria-expanded")) !== "true") await rail.click();
    const panel = page.locator("mp-layers-panel");
    await panel.getByRole("searchbox").fill("daily 1 km");
    await panel.getByRole("button", { name: `Show ${LAG_TITLE} on map`, exact: true }).click();
    await expect(notice(page).getByRole("status")).toContainText(`${LAG_TITLE} has no data for 12 Dec 2026.`);
    await expect(notice(page).locator(".notice", { hasText: LAG_TITLE })).toHaveCount(1);
    await expect(page.locator("mp-status")).not.toContainText("has no data");
    await notice(page)
      .getByRole("button", { name: /^Jump to 8 Dec 2026/ })
      .click();
    expect((await state(page)).when.end).toBe("2026-12-08");
    await expect(notice(page).locator(".notice", { hasText: LAG_TITLE })).toHaveCount(0);
  });

  test("stays just above the date bar when the bar is retracted to its pill", async ({ page }) => {
    await failOnNextDay(page);
    await page.locator("mp-datebar").getByRole("button", { name: "Hide date bar" }).click();
    await expect(page.locator("mp-datebar .pill")).toBeVisible();
    const gap = async () => {
      const n = await notice(page).locator(".notice").boundingBox();
      const bar = await page.locator("mp-datebar").boundingBox();
      return bar!.y - (n!.y + n!.height);
    };
    await expect.poll(gap).toBeGreaterThanOrEqual(-1);
    await expect.poll(gap).toBeLessThan(24);
  });

  for (const width of [320, 375]) {
    test(`phone ${width}px: full width above the date bar, touch targets 44px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 700 });
      await failOnNextDay(page);
      const n = await notice(page).locator(".notice").boundingBox();
      const bar = await page.locator("mp-datebar").boundingBox();
      expect(n!.y + n!.height).toBeLessThanOrEqual(bar!.y + 1);
      expect(n!.x).toBeGreaterThanOrEqual(0);
      expect(n!.x + n!.width).toBeLessThanOrEqual(width);
      const jump = await notice(page)
        .getByRole("button", { name: /^Jump to/ })
        .boundingBox();
      if (await page.evaluate(() => matchMedia("(pointer: coarse)").matches))
        expect(jump!.height).toBeGreaterThanOrEqual(44);
    });
  }

  for (const scheme of ["light", "dark"] as const) {
    test(`${scheme}: the range pill is a filled, rounded tag`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await mockLatest(page);
      await openApp(page, "?v=-68,23,3");
      const b = page.getByRole("button", { name: "Layers", exact: true });
      if ((await b.getAttribute("aria-expanded")) !== "true") await b.click();
      const panel = page.locator("mp-layers-panel");
      await panel.getByRole("searchbox").fill("25 km");
      const tag = panel.locator(".date-tag").first();
      await expect(tag).toBeVisible();
      const css = await tag.evaluate((e) => {
        const c = getComputedStyle(e);
        return { bg: c.backgroundColor, radius: parseFloat(c.borderTopLeftRadius), color: c.color };
      });
      expect(css.bg).not.toBe("rgba(0, 0, 0, 0)");
      expect(css.radius).toBeGreaterThan(8);
      expect(css.bg).not.toBe(css.color);
      await page.screenshot({ path: `test-results/date-tag-${scheme}.png` });
      const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
      expect(axe.violations.filter((v) => ["serious", "critical"].includes(v.impact ?? ""))).toEqual([]);
    });
  }
});
