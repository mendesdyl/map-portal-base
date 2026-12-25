import { expect, test } from "@playwright/test";
import { editLayer, openApp, prepare, setLayer, state } from "./helpers";

const search = (page: import("@playwright/test").Page) => new URL(page.url()).search;

test.describe("URL state", () => {
  test("opens a shared link exactly", async ({ page }) => {
    await openApp(
      page,
      "?v=-75.5,38.25,6&d=2026-12-01&bm=esri-dark-gray&l=level:o=60&l=sst-mur:p=alg:r=275,300",
    );
    const s = await state(page);
    expect(s.view).toEqual({ center: [-75.5, 38.25], zoom: 6 });
    expect(s.when.end).toBe("2026-12-01");
    expect(s.basemap).toBe("esri-dark-gray");
    expect(s.layers.map((l) => l.id)).toEqual(["level", "sst-mur"]);
    await expect(page.getByLabel("Date (UTC)")).toHaveValue("2026-12-01");
  });

  test("updates the address bar as the date and layers change, and reload restores it", async ({ page }) => {
    await openApp(page, "?v=-68,23,3&d=2026-12-10");
    await page.getByRole("button", { name: "Previous date" }).click();
    await expect.poll(() => search(page)).toContain("d=2026-12-09");
    await page.keyboard.press("l");
    await page.locator("mp-layers-panel").getByRole("searchbox").fill("sea level anomaly");
    await page.locator("mp-layers-panel button.pick").first().click();
    await expect.poll(() => search(page)).toMatch(/&l=[a-z0-9-]+$/);
    const before = search(page);
    await page.reload();
    await page.waitForFunction(() => Boolean((window as unknown as { __mp?: unknown }).__mp));
    expect(search(page)).toBe(before);
    expect((await state(page)).when.end).toBe("2026-12-09");
  });

  test("Back undoes a layer change", async ({ page }) => {
    await openApp(page, "?v=-68,23,3&d=2026-12-10&l=level");
    await page.keyboard.press("l");
    await page.locator("mp-layers-panel").getByRole("searchbox").fill("daily 1 km");
    await setLayer(page.locator("mp-layers-panel"), "Sea surface temperature, daily 1 km", true);
    await expect.poll(() => search(page)).toContain("l=sst-mur");
    await page.goBack();
    await expect.poll(async () => (await state(page)).layers.map((l) => l.id)).toEqual(["level"]);
  });

  test("permalinks of an older portal still work", async ({ page }) => {
    await prepare(page);
    await editLayer(page, "gridded", "sst-mur", (l) => {
      l.legacyId = "tempOld";
    });
    await openApp(page, "?layer1=tempOld&layer2=LEVELc&lat=30&lon=-80&z=5&date=20261205");
    const s = await state(page);
    expect(s.layers.map((l) => l.id)).toEqual(["sst-mur", "level"]);
    expect(s.view).toEqual({ center: [-80, 30], zoom: 5 });
    expect(s.when.end).toBe("2026-12-05");
    expect(search(page)).toBe("?v=-80,30,5&d=2026-12-05&l=sst-mur&l=level");
  });
});
