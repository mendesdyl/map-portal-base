import { expect, test } from "@playwright/test";
import { openApp } from "./helpers";

test.describe("drawer height cap (app.json ui.maxPanelHeight)", () => {
  test("desktop: the open Layers drawer is at most 60% of the window height", async ({ page }, info) => {
    test.skip(info.project.name === "phone", "desktop rule");
    await page.setViewportSize({ width: 1280, height: 800 });
    await openApp(page);
    const drawer = page.locator("mp-app .drawer-pos");
    await expect(drawer).toBeVisible();
    const box = (await drawer.boundingBox())!;
    expect(box.height).toBeLessThanOrEqual(0.6 * 800 + 1);
    expect(box.height).toBeGreaterThan(240);
  });

  test("phone: the drawer is still the full sheet", async ({ page }, info) => {
    test.skip(info.project.name !== "phone", "phone rule");
    await page.setViewportSize({ width: 375, height: 812 });
    await openApp(page);
    const drawer = page.locator("mp-app .drawer-pos");
    if (!(await drawer.isVisible())) await page.getByRole("button", { name: "Layers", exact: true }).click();
    await expect(drawer).toBeVisible();
    const box = (await drawer.boundingBox())!;
    expect(box.height).toBeGreaterThan(0.6 * 812);
  });
});
