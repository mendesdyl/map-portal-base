// A layer whose own service fails moves to its next one. The fallback is added to the config here, by
// route interception, so the test does not depend on which layers the demo gives one.
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { editLayer, failTiles, mockCoverage, openApp, openOnTheMap, prepare, state } from "./helpers";
import { makePng } from "./png";

const tile = makePng(256, (x) => [200, x % 256, 40, 255]);
const TITLE = "Sea level anomaly";
const CREDIT = "Generated using Example Service Information; https://doi.org/10.0000/example";

/** Give the layer an xyz-time fallback, fail its own tiles, and answer the fallback with `status`. */
async function open(page: Page, fallbackStatus: 200 | 500, ownStatus = 500) {
  await prepare(page);
  await editLayer(page, "gridded", "level", (layer) => {
    layer.fallbacks = [
      {
        service: "esri",
        product: "Stand-in",
        attribution: CREDIT,
        source: {
          type: "xyz-time",
          url: "https://fallback.test/{z}/{x}/{y}.png",
          projection: "EPSG:3857",
          tileSize: 256,
          minZoom: 0,
          maxZoom: 7,
        },
      },
    ];
  });
  await failTiles(page, "/Test_Sea_Level/", ownStatus);
  await page.route("**/fallback.test/**", (route) =>
    fallbackStatus === 200
      ? route.fulfill({ contentType: "image/png", body: tile })
      : route.fulfill({ status: 500, body: "" }),
  );
  await openApp(page, "?d=2026-12-09&l=level");
}

const active = (page: Page) =>
  page.evaluate(() => {
    const mp = (
      window as unknown as {
        __mp: { store: { get(): { layers: { uid: string }[] } }; active: { get(u: string): unknown } };
      }
    ).__mp;
    return mp.active.get(mp.store.get().layers[0]!.uid);
  });
const notice = (page: Page) => page.locator("mp-nodata-notice .notice");

test.describe("fallback services", () => {
  test.beforeEach(async ({ page }) => {
    await page.clock.install({ time: new Date("2026-12-14T12:00:00Z") });
  });

  test("switches to the next service, says so and credits it", async ({ page, isMobile }) => {
    await open(page, 200);
    await expect.poll(() => active(page)).toEqual({ index: 1, status: "ok" });
    await expect(page.locator("mp-status")).toContainText("NASA GIBS could not draw this date; showing");
    await expect(notice(page)).toHaveCount(0);
    expect((await state(page)).layers).toHaveLength(1);

    const sec = await openOnTheMap(page);
    await expect(sec.locator(".via")).toContainText("via Esri");
    // This stand-in draws its own colours: no dead palette controls.
    await expect(sec.getByRole("button", { name: `Edit palette: ${TITLE}` })).toHaveCount(0);
    const link = page.locator("mp-attribution a");
    await expect(link).toHaveAttribute("href", "https://doi.org/10.0000/example");
    await expect(page.locator("mp-attribution")).toContainText("Generated using Example Service Information");
    // On a phone the open panel takes the place of the date bar and the legend.
    if (isMobile) await page.getByRole("button", { name: "Close panel" }).click();
    // The whole credit stays visible, so the controls above it make room.
    const box = async (sel: string) => (await page.locator(sel).first().boundingBox())!;
    const credit = await box("mp-attribution .line");
    for (const sel of ["mp-datebar", "mp-legend"]) {
      const b = await box(sel);
      expect(b.y + b.height, sel).toBeLessThanOrEqual(credit.y + 1);
    }
    const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
    expect(axe.violations.filter((v) => ["serious", "critical"].includes(v.impact ?? ""))).toEqual([]);
  });

  test("says that the layer could not load when every service fails", async ({ page }) => {
    await open(page, 500);
    await expect(page.locator("mp-status")).toContainText("could not load (HTTP 500)");
    expect(await active(page)).toEqual({ index: 0, status: "failed" });
    await expect(notice(page)).toHaveCount(0);
  });

  test("shows the no-data notice when a service has none and the next cannot help", async ({ page }) => {
    await open(page, 500, 404);
    await expect(notice(page)).toContainText(`${TITLE} has no data for 9 Dec 2026.`);
    expect(await active(page)).toEqual({ index: 0, status: "failed" });
    await expect(notice(page)).toHaveCount(1);
  });

  test("the demo's own backup draws a day the first service has not", async ({ page }) => {
    const urls = await prepare(page);
    await failTiles(page, "/GHRSST_L4_MUR_Sea_Surface_Temperature/");
    await openApp(page, "?d=2026-12-09&l=sst-mur");
    await expect.poll(() => active(page)).toEqual({ index: 1, status: "ok" });
    expect(urls.some((u) => u.includes("/GHRSST_L4_GAMSSA_GDS2_Sea_Surface_Temperature/"))).toBe(true);
    await expect((await openOnTheMap(page)).locator(".via")).toContainText("via NASA GIBS");
  });

  test("a failing own service is not called no data because the backup has none", async ({ page }) => {
    await prepare(page);
    await failTiles(page, "/GHRSST_L4_MUR_Sea_Surface_Temperature/", 500);
    await failTiles(page, "/GHRSST_L4_GAMSSA_GDS2_Sea_Surface_Temperature/", 404);
    await openApp(page, "?d=2026-12-09&l=sst-mur");
    await expect(page.locator("mp-status")).toContainText("could not load (HTTP 500)");
    expect(await active(page)).toEqual({ index: 0, status: "failed" });
    await expect(notice(page)).toHaveCount(0);
  });

  test("a day the backup misses is not asked for; the notice jumps to one it has", async ({ page }) => {
    const urls = await prepare(page);
    const backup = () => urls.filter((u) => u.includes("GAMSSA_GDS2_Sea_Surface_Temperature/default"));
    await failTiles(page, "/GHRSST_L4_MUR_Sea_Surface_Temperature/");
    await mockCoverage(page, {
      down: { "sst-mur": { state: "removed", since: "2026-12-14" } },
      sources: {
        "gibs/GHRSST_L4_GAMSSA_GDS2_Sea_Surface_Temperature": {
          start: "2008-07-23",
          end: "2026-12-12",
          gaps: ["2026-12-08/2026-12-09"],
        },
      },
    });
    await openApp(page, "?d=2026-12-09&l=sst-mur");
    await expect.poll(() => active(page)).toMatchObject({ status: "failed" });
    expect(backup()).toEqual([]);
    await notice(page)
      .getByRole("button", { name: /^Jump to/ })
      .click();
    await expect.poll(() => active(page)).toEqual({ index: 1, status: "ok" });
    expect(backup()[0]).toContain("/2026-12-07/");
  });
});
