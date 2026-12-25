import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { failTiles, openApp, setLayer, state, waitForRender } from "./helpers";

// Fixed clock: today is 2026-12-14, so the default start date is 2026-12-12.
const LAG = "sst-mur";
const LAG_TITLE = "Sea surface temperature, daily 1 km";
const ALONE = "level"; // has no backup service
const ALONE_TITLE = "Sea level anomaly";

const mockLatest = (page: Page, status = 200) =>
  page.route("**/snapshots/latest.json", (route) =>
    status === 200
      ? route.fulfill({
          contentType: "application/json",
          body: JSON.stringify({
            generated: "2026-12-14T00:00:00Z",
            layers: {
              [LAG]: { latest: "2026-12-08" },
              [ALONE]: { latest: "2026-12-08" },
              hourly: { latest: "2026-12-13" },
            },
          }),
        })
      : route.fulfill({ status, body: "" }),
  );

test.describe("latest dates", () => {
  test.beforeEach(async ({ page }) => {
    await page.clock.install({ time: new Date("2026-12-14T12:00:00Z") });
  });

  test("first load starts at the first layer's latest date; a URL date wins", async ({ page }) => {
    await mockLatest(page);
    await openApp(page, `?l=${LAG}`);
    expect((await state(page)).when.end).toBe("2026-12-08");
    await page.getByRole("button", { name: "Active layers" }).click();
    await expect(page.locator("mp-active-section").getByText("Latest: 8 Dec 2026")).toBeVisible();
    await page.goto(`/?d=2026-12-12&l=${LAG}`);
    await page.waitForFunction(() => Boolean((window as unknown as { __mp?: unknown }).__mp));
    expect((await state(page)).when.end).toBe("2026-12-12");
  });

  test("turning on a lagging layer raises the no-data notice with a jump to its latest date", async ({
    page,
  }) => {
    await mockLatest(page);
    await openApp(page, "?d=2026-12-12&l=truecolor");
    await failTiles(page, "/Test_Sea_Level/default/2026-12-12/"); // no tiles after 8 Dec
    expect((await state(page)).when.end).toBe("2026-12-12");
    const rail = page.getByRole("button", { name: "Layers", exact: true });
    if ((await rail.getAttribute("aria-expanded")) !== "true") await rail.click();
    const panel = page.locator("mp-layers-panel");
    await panel.getByRole("searchbox").fill("sea level");
    await setLayer(panel, ALONE_TITLE, true);
    const notice = page.locator("mp-nodata-notice");
    await expect(notice.getByRole("status")).toContainText(`${ALONE_TITLE} has no data for 12 Dec 2026.`);
    await expect(page.locator("mp-status")).not.toContainText("newest data is");
    expect((await state(page)).when.end).toBe("2026-12-12"); // not moved automatically
    const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
    expect(axe.violations.filter((v) => ["serious", "critical"].includes(v.impact ?? ""))).toEqual([]);
    const go = notice.getByRole("button", { name: /^Jump to 8 Dec 2026/ });
    await go.focus();
    await page.keyboard.press("Enter");
    expect((await state(page)).when.end).toBe("2026-12-08");
    await expect(go).toHaveCount(0);
  });

  test("no notice for a layer whose backup service may still have the day", async ({ page }) => {
    await mockLatest(page);
    await openApp(page, "?d=2026-12-12&l=truecolor");
    const rail = page.getByRole("button", { name: "Layers", exact: true });
    if ((await rail.getAttribute("aria-expanded")) !== "true") await rail.click();
    const panel = page.locator("mp-layers-panel");
    await panel.getByRole("searchbox").fill("daily 1 km");
    await setLayer(panel, LAG_TITLE, true);
    await waitForRender(page);
    await expect(page.locator("mp-nodata-notice .notice")).toHaveCount(0);
  });

  test("a missing snapshot changes nothing", async ({ page }) => {
    await mockLatest(page, 404);
    await openApp(page, `?l=${LAG}`);
    expect((await state(page)).when.end).toBe("2026-12-12");
    await page.getByRole("button", { name: "Active layers" }).click();
    await expect(page.locator("mp-active-section").getByText(/Latest:/)).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("button", { name: /^Jump to / })).toHaveCount(0);
  });
});
