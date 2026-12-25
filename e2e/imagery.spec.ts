import { expect, test } from "@playwright/test";
import { layerToggle, openApp, prepare, setLayer, state, waitForRender } from "./helpers";

test.describe("imagery layers", () => {
  test("tiles are requested for the selected date, 404s are silent, a new date re-requests", async ({
    page,
  }) => {
    const urls = await prepare(page);
    await openApp(page, "?v=-68,23,3&d=2026-12-10&l=truecolor");
    const own = () => urls.filter((u) => u.includes("/VIIRS_NOAA20_CorrectedReflectance_TrueColor/"));
    await expect.poll(() => own().length).toBeGreaterThan(0);
    expect(own().every((u) => u.includes("/default/2026-12-10/"))).toBe(true);
    expect(own().some((u) => /\/\d+\/1\.jpg$/.test(u))).toBe(true); // an odd column: the fixture has none

    // 404 tiles leave no error status and no page error.
    await waitForRender(page);
    await expect(page.locator("mp-status")).not.toContainText(/error|no data|failed/i);

    urls.length = 0;
    await page.getByRole("button", { name: "Previous date" }).click();
    await expect.poll(() => own().length).toBeGreaterThan(0);
    expect(own().every((u) => u.includes("/2026-12-09/"))).toBe(true);
  });

  test("a layer without a date asks for the same tiles whatever the date", async ({ page }) => {
    const urls = await prepare(page);
    await openApp(page, "?v=-68,23,3&d=2026-12-10&l=coastlines");
    const own = () => urls.filter((u) => u.includes("/Coastlines/"));
    await expect
      .poll(() => own().some((u) => u.includes("/Coastlines/default/GoogleMapsCompatible_Level9/")))
      .toBe(true);
    await waitForRender(page);
    const before = own().length;
    await page.getByRole("button", { name: "Previous date" }).click();
    await waitForRender(page);
    expect(own()).toHaveLength(before);
    expect(own().some((u) => /2026-12-/.test(u))).toBe(false);
  });

  test("imagery layers stack: each one turned on stays on, the newest on top", async ({ page }) => {
    await openApp(page, "?v=-68,23,3&d=2026-12-10&l=truecolor");
    await page.keyboard.press("l");
    const panel = page.locator("mp-layers-panel");
    await panel.getByRole("searchbox").fill("color");
    await setLayer(panel, "GeoColor, every 10 minutes (GOES-East)", true);
    await panel.getByRole("searchbox").fill("land");
    await setLayer(panel, "Land cover, United States (2001)", true);
    expect((await state(page)).layers.map((l) => l.id)).toEqual(["truecolor", "geocolor-east", "land-cover"]);
    await panel.getByRole("searchbox").fill("color");
    for (const name of ["True color, daily (VIIRS)", "GeoColor, every 10 minutes (GOES-East)"])
      await expect(layerToggle(panel, name)).toHaveAttribute("aria-pressed", "true");
  });

  test("a ten-minute layer shows the time stepper and requests the 10-minute slot", async ({ page }) => {
    const urls = await prepare(page);
    await openApp(page, "?v=-68,23,3&d=2026-12-10T12:00Z&l=geocolor-east");
    const own = () => urls.filter((u) => u.includes("/GOES-East_ABI_GeoColor/"));
    await expect.poll(() => own().length).toBeGreaterThan(0);
    expect(own().every((u) => u.includes("/2026-12-10T12:00:00Z/"))).toBe(true);

    const hour = page.getByLabel("Hour (UTC)");
    const minute = page.getByLabel("Minute (UTC)");
    await expect(hour).toBeVisible();
    await expect(hour).toHaveValue("12");
    await expect(minute).toHaveValue("00");
    urls.length = 0;
    await page.getByRole("button", { name: "Previous date" }).click(); // one 10-minute step back
    await expect(hour).toHaveValue("11");
    await expect(minute).toHaveValue("50");
    await expect.poll(() => own().length).toBeGreaterThan(0);
    expect(own().every((u) => u.includes("/2026-12-10T11:50:00Z/"))).toBe(true);
  });

  test("an ended layer is marked, says until when, and still opens on a day it has", async ({ page }) => {
    const urls = await prepare(page);
    await openApp(page, "?v=-68,23,3&d=2015-06-01&l=sst-oi");
    await expect
      .poll(() =>
        urls.some((u) => u.includes("/GHRSST_L4_AVHRR-OI_Sea_Surface_Temperature/default/2015-06-01/")),
      )
      .toBe(true);
    await page.keyboard.press("l");
    const panel = page.locator("mp-layers-panel");
    await panel.getByRole("searchbox").fill("25 km");
    await expect(layerToggle(panel, "Sea surface temperature, daily 25 km (ended)")).toHaveAttribute(
      "title",
      /No data after 2020-04-04/,
    );
  });
});
