import { expect, test, type Page } from "@playwright/test";
import { openApp, state } from "./helpers";

async function openLayers(page: Page) {
  const b = page.getByRole("button", { name: "Layers", exact: true });
  if ((await b.getAttribute("aria-expanded")) !== "true") await b.click();
}

// Audit round 1: the whole layer row toggles its layer, and sliders and links are big enough to hit.
test.describe("target sizes", () => {
  test("a click anywhere on a layer row toggles it, but not on its (i) button", async ({ page }) => {
    await openApp(page, "?v=-68,23,3");
    await openLayers(page);
    const panel = page.locator("mp-layers-panel");
    await panel.getByRole("searchbox", { name: "Search layers" }).fill("daily 1 km");
    const row = panel.locator("li.row").first();
    await expect(row).toBeVisible();
    const box = (await row.boundingBox())!;
    // Right of the label text, left of the (i) button: still the row.
    await row.click({ position: { x: box.width * 0.6, y: box.height / 2 } });
    expect((await state(page)).layers.length).toBe(1);
    await row.click({ position: { x: box.width * 0.6, y: box.height / 2 } });
    expect((await state(page)).layers.length).toBe(0);
    await row.getByRole("button", { name: /^Layer description:/ }).click();
    expect((await state(page)).layers.length).toBe(0);
  });

  test("phone: layer rows and sliders are at least 44px tall", async ({ page, isMobile }) => {
    test.skip(!isMobile, "touch sizing is for the phone project");
    await openApp(page, "?v=-68,23,3");
    await openLayers(page);
    const panel = page.locator("mp-layers-panel");
    await panel.getByRole("searchbox", { name: "Search layers" }).fill("daily 1 km");
    const row = panel.locator("li.row").first();
    expect((await row.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await row.click();
    await page.getByRole("button", { name: "Active layers" }).click();
    const slider = page.locator("mp-active-section input[type=range]").first();
    await expect(slider).toBeVisible();
    expect((await slider.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await page.getByRole("button", { name: "Help", exact: true }).click();
    const link = page.locator("mp-help-panel li a").first();
    expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    expect((await page.locator("mp-attribution button").boundingBox())!.height).toBeGreaterThanOrEqual(44);
  });

  test("desktop: sliders, help links and the attribution button are at least 24px", async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, "desktop sizing");
    await openApp(page, "?v=-68,23,3&l=sst-mur");
    await page.getByRole("button", { name: "Active layers" }).click();
    const slider = page.locator("mp-active-section input[type=range]").first();
    await expect(slider).toBeVisible();
    expect((await slider.boundingBox())!.height).toBeGreaterThanOrEqual(24);
    await page.getByRole("button", { name: "Help", exact: true }).click();
    expect((await page.locator("mp-help-panel li a").first().boundingBox())!.height).toBeGreaterThanOrEqual(
      24,
    );
    expect((await page.locator("mp-attribution button").boundingBox())!.height).toBeGreaterThanOrEqual(24);
  });
});
