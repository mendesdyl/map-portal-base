import { expect, test, type Page } from "@playwright/test";
import { openApp, state } from "./helpers";

type Box = { x: number; y: number; width: number; height: number };
const box = async (page: Page, sel: string): Promise<Box> => (await page.locator(sel).first().boundingBox())!;
const hit = (a: Box, b: Box) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
const setState = (page: Page, patch: Record<string, unknown>) =>
  page.evaluate((p) => {
    const { store } = (window as unknown as { __mp: { store: { update(f: (s: object) => object): void } } })
      .__mp;
    store.update((s) => ({ ...s, ...p }));
  }, patch);
const BARE = "?v=-68,23,3&l=level";

test.describe("floating icon groups and the pointer on the drawer", () => {
  test("no full-height bar: compact groups, the map shows through at the left edge", async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, "phones use a row of icons");
    await openApp(page);
    const vp = page.viewportSize()!;
    const top = await box(page, "mp-app nav[aria-label='Tools']");
    const low = await box(page, "mp-app [aria-label='Help and map view']");
    // Six buttons (layers, active, toolkit, basemaps, cart, my data): well short of full height.
    expect(top.height).toBeLessThan(vp.height * 0.45);
    expect(top.width).toBeLessThan(60);
    expect(low.height).toBeLessThan(110);
    expect(top.y).toBeLessThan(20);
    expect(low.y + low.height).toBeGreaterThan(vp.height - 80); // bottom-left
    // Between the two groups the element under the pointer is the map, not a bar.
    const underMid = await page.evaluate(
      ([x, y]) => document.elementFromPoint(x!, y!)?.closest("#map") !== null,
      [28, vp.height / 2],
    );
    expect(underMid).toBe(true);
  });

  test("the caret points at the open panel's button and moves with it", async ({ page, isMobile }) => {
    test.skip(isMobile, "no caret on phones");
    await openApp(page);
    const centre = (b: Box) => b.y + b.height / 2;
    for (const name of ["Basemaps", "Active layers", "Layers", "Help"]) {
      // The Active layers button carries its count in its name.
      const btn = page.getByRole("button", {
        name: name === "Active layers" ? /^Active layers \(\d+\)$/ : name,
        exact: true,
      });
      if ((await btn.getAttribute("aria-expanded")) !== "true") await btn.click();
      await expect(btn).toHaveAttribute("aria-expanded", "true");
      await expect
        .poll(async () =>
          Math.abs(centre(await box(page, "mp-app .caret")) - centre((await btn.boundingBox())!)),
        )
        .toBeLessThan(4);
      const caret = await box(page, "mp-app .caret");
      const drawer = await box(page, "mp-app #drawer");
      expect(Math.abs(caret.x + caret.width / 2 - drawer.x)).toBeLessThan(8); // on the drawer's edge
      expect(caret.x).toBeGreaterThan((await btn.boundingBox())!.x); // to the right of the button
    }
  });

  test("tooltips, aria-expanded, Esc and focus return still work", async ({ page, isMobile }) => {
    test.skip(isMobile);
    await openApp(page);
    const b = page.getByRole("button", { name: "Basemaps", exact: true });
    await expect(b).toHaveAttribute("title", /Basemaps \(b\)/);
    await b.focus();
    await page.keyboard.press("Enter");
    await expect(b).toHaveAttribute("aria-expanded", "true");
    await page.keyboard.press("Escape");
    await expect(b).toHaveAttribute("aria-expanded", "false");
    await expect(b).toBeFocused();
  });
});

test.describe("cursor readout", () => {
  test("sits left of the zoom buttons, shows the centre first, keeps the last position and tracks zoom", async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, "no hover on phones");
    await openApp(page, "?v=-68,23,3");
    const readout = page.locator("mp-readout .readout");
    await expect(readout).toContainText("23.000° N");
    await expect(readout).toContainText("68.000° W");
    await expect(readout).toHaveText(/z\s+3\.0/);
    const r = await box(page, "mp-readout");
    const zoom = await box(page, ".ol-zoom");
    expect(r.x + r.width).toBeLessThanOrEqual(zoom.x);
    expect(zoom.x - (r.x + r.width)).toBeLessThan(24);
    expect(hit(r, zoom)).toBe(false);
    expect(r.y).toBeLessThan(40);
    const w0 = r.width;

    const m = await box(page, "#map");
    await page.mouse.move(m.x + m.width * 0.5, m.y + m.height * 0.3);
    await page.mouse.move(m.x + m.width * 0.51, m.y + m.height * 0.3);
    await expect(readout).not.toContainText("23.000° N");
    const text = (await readout.textContent())!;
    expect(text).toMatch(/° [NS]/);
    expect((await box(page, "mp-readout")).width).toBe(w0); // fixed-width digits: no jitter

    // Leaving the map (onto the drawer) keeps the last position; it never turns into a dash.
    const d = await box(page, "mp-app #drawer");
    await page.mouse.move(d.x + d.width / 2, d.y + d.height / 2);
    await page.waitForTimeout(150);
    expect(await readout.textContent()).toBe(text);

    await page.locator(".ol-zoom-in").click();
    await expect(readout).toHaveText(/z\s+4\.0/);
    expect((await state(page)).view.zoom).toBeCloseTo(4, 0);
    expect(await readout.getAttribute("aria-live")).toBe("off");
    expect(await readout.getAttribute("aria-label")).toBeTruthy();
  });
});

test.describe("source line", () => {
  test("lists the basemap and each active layer in draw order and follows changes", async ({ page }) => {
    await openApp(page, BARE);
    const line = page.locator("mp-attribution .line");
    await expect(line).toBeVisible();
    await expect(line).toHaveAttribute("title", /^Source: Imagery © Esri.*; Test Data Office$/);
    const bar = await box(page, "mp-datebar");
    const attr = await box(page, "mp-attribution");
    const vp = page.viewportSize()!;
    expect(attr.y + attr.height).toBeGreaterThan(vp.height - 1);
    expect(hit(attr, bar)).toBe(false);
    const legend = page.locator("mp-legend");
    if (await legend.isVisible()) expect(hit(attr, await box(page, "mp-legend"))).toBe(false);

    await setState(page, { basemap: "gibs-bluemarble" });
    await expect(line).toHaveAttribute("title", /^Source: NASA Blue Marble.*; Test Data Office$/);
    await setState(page, { layers: [] });
    await expect(line).toHaveAttribute(
      "title",
      "Source: NASA Blue Marble, NASA Earth Observatory, via NASA GIBS",
    );
    // OL's collapsed attribution button is gone.
    await expect(page.locator(".ol-attribution")).toHaveCount(0);
  });
});

test.describe("phones", () => {
  test("icon row reachable, full-width drawer without caret, short readout, tap-to-expand source", async ({
    page,
    isMobile,
  }) => {
    test.skip(!isMobile, "phone project only");
    await openApp(page, BARE);
    const vp = page.viewportSize()!;
    for (const name of ["Layers", "Basemaps", "Help", "Full map"]) {
      const b = (await page.getByRole("button", { name, exact: true }).boundingBox())!;
      expect(b.x + b.width).toBeLessThanOrEqual(vp.width - 40); // left of the zoom buttons
      expect(b.y).toBeLessThan(60);
    }
    const r = await box(page, "mp-readout");
    const zoom = await box(page, ".ol-zoom");
    expect(hit(r, zoom)).toBe(false);
    await expect(page.locator("mp-readout .zoom")).toBeVisible(); // lat/lon and zoom (round 3)

    await page.getByRole("button", { name: "Basemaps", exact: true }).click();
    const drawer = await box(page, "mp-app #drawer");
    expect(drawer.width).toBeGreaterThanOrEqual(vp.width - 2 * 12 - 1); // all but the margin round it
    await expect(page.locator("mp-app .caret")).toBeHidden();
    // The icon row stays reachable while the drawer is open.
    await page.getByRole("button", { name: "Layers", exact: true }).click();
    await expect(page.getByRole("button", { name: "Layers", exact: true })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    await page.getByRole("button", { name: "Close panel" }).click();

    const line = page.locator("mp-attribution .line");
    const h1 = (await line.boundingBox())!.height;
    expect(h1).toBeLessThanOrEqual(44); // one truncated line (a 44px touch target on phones)
    await line.click();
    await expect(line).toHaveAttribute("aria-expanded", "true");
    expect((await line.boundingBox())!.height).toBeGreaterThanOrEqual(h1);
  });
});
