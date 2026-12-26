import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { openApp, paintedFraction, state, waitForRender } from "./helpers";
import { makePng } from "./png";

test.describe("app shell", () => {
  test("landmarks and heading order stay axe-clean (region, heading-order)", async ({ page }) => {
    await openApp(page);
    const scan = async () =>
      (await new AxeBuilder({ page }).withRules(["region", "heading-order"]).analyze()).violations.map(
        (v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`,
      );
    expect(await scan(), "first load").toEqual([]);
    for (const name of [/^Active layers/, /^Help$/, /^Toolkit$/]) {
      await page.getByRole("button", { name }).click();
      expect(await scan(), String(name)).toEqual([]);
    }
  });

  test("renders basemap tiles onto the map canvas", async ({ page }) => {
    // A URL that names a view but no layers opens a bare map: every pixel is the basemap's.
    await openApp(page, "?v=-68,23,3");
    expect(await paintedFraction(page)).toBeGreaterThan(0.9);
  });

  test("switches basemap, including a dated GIBS basemap", async ({ page }) => {
    // A URL that names a view but no layers opens a bare map: every pixel is the basemap's.
    await page.route("**/gibs.earthdata.nasa.gov/**", (route) =>
      route.fulfill({
        headers: { "access-control-allow-origin": "*" },
        contentType: "image/png",
        body: makePng(256, () => [20, 60, 120, 255]),
      }),
    );
    await openApp(page, "?v=-68,23,3");
    await page.getByRole("button", { name: "Basemaps" }).click();
    await page.getByRole("radio", { name: /VIIRS NOAA-20/ }).check();
    expect((await state(page)).basemap).toBe("gibs-viirs-n20");
    await waitForRender(page);
    expect(await paintedFraction(page)).toBeGreaterThan(0.5);
  });

  test("opens and closes drawer panels from the rail and keyboard", async ({ page, isMobile }) => {
    await openApp(page);
    const layers = page.getByRole("button", { name: "Layers", exact: true });
    // Open on load (app.json ui.defaultPanel) without taking focus; closed on phones.
    if (!isMobile) {
      await expect(layers).toHaveAttribute("aria-expanded", "true");
      await expect(page.getByRole("searchbox", { name: "Search layers" })).not.toBeFocused();
      await layers.click();
    }
    await expect(layers).toHaveAttribute("aria-expanded", "false");
    await layers.click();
    await expect(layers).toHaveAttribute("aria-expanded", "true");
    // Touch screens keep focus on the button so the on-screen keyboard doesn't cover the list.
    const search = page.getByRole("searchbox", { name: "Search layers" });
    if (isMobile) await expect(search).not.toBeFocused();
    else await expect(search).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(layers).toHaveAttribute("aria-expanded", "false");
    await expect(layers).toBeFocused();
    await page.keyboard.press("?");
    await expect(page.getByRole("heading", { name: "Help" })).toBeVisible();
  });

  test("steps the date with buttons and [ ] keys", async ({ page }) => {
    await openApp(page);
    // Opens two days back (data arrives late).
    const opened = (await state(page)).when.end;
    await page.getByRole("button", { name: "Today" }).click();
    const today = (await state(page)).when.end;
    expect(opened < today).toBe(true);
    await expect(page.getByRole("button", { name: "Next date" })).toBeDisabled();
    await page.getByRole("button", { name: "Previous date" }).click();
    const prev = (await state(page)).when.end;
    expect(prev < today).toBe(true);
    await page.locator("#map").click();
    await page.keyboard.press("]");
    expect((await state(page)).when.end).toBe(today);
    await page.getByLabel("Date (UTC)").fill("2026-01-15");
    await page.getByLabel("Date (UTC)").dispatchEvent("change");
    expect((await state(page)).when.end).toBe("2026-01-15");
  });

  test("shows cursor coordinates over the map", async ({ page, isMobile }) => {
    test.skip(isMobile, "no hover on phones; readout is hidden");
    await openApp(page);
    const box = (await page.locator("#map").boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await expect(page.locator("mp-readout")).toContainText(/° [NS], .*° [EW]/);
  });

  test("pans the map and records the view in state", async ({ page, isMobile }) => {
    test.skip(isMobile, "drag gesture differs on touch");
    await openApp(page);
    const before = (await state(page)).view.center;
    const box = (await page.locator("#map").boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 200, box.y + box.height / 2, { steps: 5 });
    await page.mouse.up();
    // Dragging right moves the centre west. Kinetic panning can carry it across the antimeridian,
    // so compare the longitude change wrapped to [-180, 180) rather than the raw values.
    const westward = (lon: number) => ((((lon - before[0]) % 360) + 540) % 360) - 180;
    await expect.poll(async () => westward((await state(page)).view.center[0])).toBeLessThan(0);
  });

  test("has no serious accessibility violations", async ({ page }) => {
    await openApp(page);
    await page.getByRole("button", { name: "Layers", exact: true }).click();
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    const serious = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
    expect(serious.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
  });

  test("layers drawer is open on load, floats, and can be closed and reopened", async ({
    page,
    isMobile,
  }) => {
    await openApp(page);
    const drawer = page.locator("mp-app #drawer");
    if (isMobile) await page.getByRole("button", { name: "Layers", exact: true }).click(); // closed on phones
    await expect(drawer).toBeVisible();
    const vp = page.viewportSize()!;
    const box = (await drawer.boundingBox())!;
    if (!isMobile) {
      expect(box.width).toBeLessThanOrEqual(328);
      expect(box.y + box.height).toBeLessThan(vp.height - 90); // leaves the bottom-left stack free
    }
    await page.getByRole("button", { name: "Close panel" }).click();
    await expect(drawer).toBeHidden();
    await expect(page.getByRole("button", { name: "Layers", exact: true })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    await page.getByRole("button", { name: "Layers", exact: true }).click();
    await expect(drawer).toBeVisible();
  });

  test("scale lines sit bottom-left without overlapping other controls", async ({ page, isMobile }) => {
    test.skip(isMobile, "phones park the scale line under the icon row");
    for (const size of [
      { width: 800, height: 600 },
      { width: 1440, height: 900 },
    ]) {
      await page.setViewportSize(size);
      await openApp(page);
      const rects = async (sel: string) => (await page.locator(sel).first().boundingBox())!;
      const metric = await rects(".mp-scale-metric");
      const imperial = await rects(".mp-scale-imperial");
      const drawer = await rects("mp-app #drawer");
      const low = await rects("mp-app [aria-label='Help and map view']");
      const attr = await rects("mp-attribution");
      for (const r of [metric, imperial]) {
        expect(r.x + r.width / 2).toBeLessThan(size.width / 2);
        expect(r.y).toBeGreaterThan(size.height / 2);
      }
      const bar = await rects("mp-datebar");
      const hit = (a: { x: number; y: number; width: number; height: number }, b: typeof a) =>
        a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
      for (const a of [metric, imperial]) {
        expect(hit(a, drawer), "drawer overlaps bottom-left stack").toBe(false);
        expect(hit(a, bar), "date bar overlaps bottom-left stack").toBe(false);
        expect(hit(a, low), "icon group overlaps scale line").toBe(false);
        expect(hit(a, attr), "source line overlaps scale line").toBe(false);
      }
      expect(hit(metric, imperial)).toBe(false);
      const legend = page.locator("mp-legend");
      if (await legend.isVisible()) expect(hit(await rects("mp-legend"), bar)).toBe(false);
    }
  });

  test("legend closes and reopens", async ({ page }) => {
    await openApp(page);
    await page.keyboard.press("Escape");
    const legend = page.locator("mp-legend");
    const close = legend.getByRole("button", { name: "Close legend" });
    if (!(await close.isVisible())) await legend.getByRole("button", { name: /^Legend/ }).click(); // reopen if collapsed
    await close.click();
    await expect(close).toBeHidden();
    const open = legend.getByRole("button", { name: "Legend", exact: true });
    await expect(open).toHaveAttribute("aria-expanded", "false");
    await open.click();
    await expect(close).toBeVisible();
  });

  test("theme follows the OS setting live", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "dark" });
    await openApp(page);
    const bg = () =>
      page.locator(".mp-portal").evaluate((el) => getComputedStyle(el).getPropertyValue("--mp-fg"));
    const surface = () => page.locator(".mp-portal").evaluate((el) => getComputedStyle(el).backgroundColor);
    const dark = await surface();
    await page.emulateMedia({ colorScheme: "light" });
    await expect.poll(surface).not.toBe(dark);
    const light = await surface();
    expect(light).toBe("rgb(244, 246, 248)");
    await page.emulateMedia({ colorScheme: "dark" });
    await expect.poll(surface).toBe(dark);
    expect(await bg()).toBeTruthy();
  });

  test("Help opens in the drawer and Full map hides and restores the panels", async ({ page }) => {
    await openApp(page);
    const help = page.getByRole("button", { name: "Help", exact: true });
    await help.click();
    await expect(help).toHaveAttribute("aria-expanded", "true");
    await expect(page.getByRole("heading", { name: "Help" })).toBeVisible();
    await help.click();
    await expect(page.locator("mp-app #drawer")).toBeHidden();
    await help.click();
    await page.getByRole("button", { name: "Full map" }).click();
    await expect(page.getByRole("navigation", { name: "Tools" })).toBeHidden();
    await expect(page.locator("mp-app #drawer")).toBeHidden();
    await page.getByRole("button", { name: "Show panels" }).click();
    await expect(page.getByRole("navigation", { name: "Tools" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Help" })).toBeVisible(); // previous panel restored
    await expect(help).toHaveAttribute("aria-expanded", "true");
  });
});
