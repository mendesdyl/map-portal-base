import { expect, test, type Page } from "@playwright/test";
import { openApp, setLayer } from "./helpers";

type Box = { x: number; y: number; width: number; height: number };
const box = async (page: Page, sel: string): Promise<Box> => (await page.locator(sel).first().boundingBox())!;
const hit = (a: Box, b: Box) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

test.describe("active layers count on the rail", () => {
  test("shows 0, then 1 after a layer is added, in the name, tooltip and button", async ({ page }) => {
    await openApp(page);
    await page.evaluate(() =>
      (
        window as unknown as { __cw: { store: { update(f: (s: object) => object): void } } }
      ).__cw.store.update((s) => ({ ...s, layers: [], selected: null })),
    );
    const btn = page.locator('cw-app [data-panel="active"]');
    await expect(btn).toHaveAttribute("aria-label", "Active layers (0)");
    await expect(btn.locator(".count-icon")).toHaveAttribute("data-n", "0");
    await expect(btn).toHaveAttribute("title", /^Active layers \(0\)/);

    await page.keyboard.press("l");
    const panel = page.locator("cw-layers-panel");
    await panel.getByRole("searchbox").fill("daily 1 km");
    await setLayer(panel, "Sea surface temperature, daily 1 km", true);
    await page.keyboard.press("Escape"); // the drawer covers the rail on phones
    await expect(btn).toHaveAttribute("aria-label", "Active layers (1)");
    await expect(btn.locator(".count-icon")).toHaveAttribute("data-n", "1");

    // The shortcut still opens the panel.
    await page.keyboard.press("a");
    await expect(btn).toHaveAttribute("aria-expanded", "true");
  });
});

test.describe("source line placement", () => {
  for (const size of [
    { width: 1280, height: 800 },
    { width: 800, height: 600 },
  ]) {
    test(`right-aligned, narrower than the window, no overlaps at ${size.width}x${size.height}`, async ({
      page,
      isMobile,
    }) => {
      test.skip(isMobile, "desktop sizes");
      await page.setViewportSize(size);
      await openApp(page, "?v=-68,23,3&l=level");
      const attr = await box(page, "cw-attribution .line");
      expect(attr.x + attr.width).toBeGreaterThan(size.width - 2); // flush right
      // The line may fill all the space cw-app gives it (fonts differ by OS), but never reaches the rail.
      for (const b of await page.locator("cw-app .rail-btn").all())
        if (await b.isVisible()) expect(hit(attr, (await b.boundingBox())!), "rail").toBe(false);
      expect(attr.width).toBeLessThan(size.width * 0.95);
      for (const sel of ["cw-datebar", "cw-legend", ".cw-scale-metric", ".cw-scale-imperial"]) {
        if (await page.locator(sel).first().isVisible())
          expect(hit(attr, await box(page, sel)), sel).toBe(false);
      }
      const bg = await page
        .locator("cw-attribution .line")
        .evaluate((el) => getComputedStyle(el).backgroundColor);
      expect(bg).toMatch(/rgba\(.*0\.\d+\)|color\(.*\/ 0\.\d+\)/); // translucent
    });
  }

  test("on a phone the full text is reachable by tapping, and nothing overlaps", async ({
    page,
    isMobile,
  }) => {
    test.skip(!isMobile, "phone only");
    await openApp(page, "?v=-68,23,3&l=level");
    const line = page.locator("cw-attribution .line");
    const vp = page.viewportSize()!;
    const closed = await box(page, "cw-attribution .line");
    expect(closed.x + closed.width).toBeLessThanOrEqual(vp.width + 1);
    expect(closed.height).toBeLessThanOrEqual(44); // one line, a 44px touch target
    await expect(line).toHaveAttribute("title", /^Source: /);
    expect(hit(closed, await box(page, "cw-datebar"))).toBe(false);
    await line.click();
    await expect(line).toHaveAttribute("aria-expanded", "true");
    expect((await box(page, "cw-attribution .line")).height).toBeGreaterThanOrEqual(closed.height);
    const open = await line.evaluate((el) => el.scrollWidth <= el.clientWidth + 1);
    expect(open).toBe(true); // wrapped, not truncated
  });
});

test.describe("readout on phones", () => {
  test("shows the last position and the zoom level", async ({ page, isMobile }) => {
    test.skip(!isMobile, "phone only");
    await openApp(page, "?v=-68,23,3");
    const readout = page.locator("cw-readout .readout");
    await expect(readout).toContainText("23.000° N");
    await expect(page.locator("cw-readout .zoom")).toBeVisible();
    await expect(readout).toHaveText(/z\s+3\.0/);
    const r = await box(page, "cw-readout .readout");
    expect(r.x).toBeGreaterThanOrEqual(0);
    expect(r.x + r.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  });
});
