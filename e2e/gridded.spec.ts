import { expect, test } from "@playwright/test";
import { openApp, prepare } from "./helpers";

test.describe("layers with values (gibs-wmts)", () => {
  test("request tiles for the selected date, re-request on date change, never report 'no renderer'", async ({
    page,
  }) => {
    const urls = await prepare(page);
    await openApp(page, "?v=-68,23,3&d=2026-12-10&l=level&l=sst-mur:p=alg:r=275,300");
    const tiles = (layer: string) => urls.filter((u) => u.includes(`/${layer}/`));
    await expect.poll(() => tiles("Test_Sea_Level").length).toBeGreaterThan(0);
    await expect.poll(() => tiles("GHRSST_L4_MUR_Sea_Surface_Temperature").length).toBeGreaterThan(0);
    expect(tiles("Test_Sea_Level").every((u) => u.includes("/default/2026-12-10/"))).toBe(true);
    expect(tiles("GHRSST_L4_MUR_Sea_Surface_Temperature")[0]).toMatch(
      /\/2026-12-10\/GoogleMapsCompatible_Level7\/3\/\d\/\d\.png$/,
    );

    urls.length = 0;
    await page.getByRole("button", { name: "Previous date" }).click();
    await expect.poll(() => tiles("Test_Sea_Level").length).toBeGreaterThan(0);
    await expect.poll(() => tiles("GHRSST_L4_MUR_Sea_Surface_Temperature").length).toBeGreaterThan(0);
    expect(urls.filter((u) => u.includes("/2026-12-10/"))).toEqual([]);

    await expect(page.locator("body")).not.toContainText("no renderer");
    await expect(page.locator("body")).not.toContainText("No data for");
  });
});
