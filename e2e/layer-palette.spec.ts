import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { layerToggle, openApp, setLayer } from "./helpers";

const NAME = "Sea surface temperature, daily 1 km"; // palette Turbo, 273 to 305 kelvin, linear

async function clearLayers(page: Page) {
  await page.evaluate(() =>
    (window as unknown as { __cw: { store: { update(f: (s: object) => object): void } } }).__cw.store.update(
      (s) => ({ ...s, layers: [], selected: null }),
    ),
  );
}

async function setStyle(page: Page, patch: Record<string, unknown>) {
  await page.evaluate((p) => {
    type L = { id: string };
    (
      window as unknown as { __cw: { store: { update(f: (s: { layers: L[] }) => object): void } } }
    ).__cw.store.update((s) => ({ ...s, layers: s.layers.map((l) => ({ ...l, ...p })) }));
  }, patch);
}

async function openList(page: Page) {
  await page.keyboard.press("l");
  const panel = page.locator("cw-layers-panel");
  await panel.getByRole("searchbox").fill("daily 1 km");
  return panel;
}

test.describe("layer list colour bar", () => {
  test("a checked gridded layer shows a horizontal palette bar with min and max, and unchecking removes it", async ({
    page,
  }) => {
    await openApp(page);
    await clearLayers(page);
    const panel = await openList(page);
    const bars = panel.locator("ul.results cw-palette-bar");
    await expect(bars).toHaveCount(0);
    await setLayer(panel, NAME, true);
    const img = bars.getByRole("img");
    await expect(img).toHaveAttribute("aria-label", "Palette: 273 to 305 kelvin");
    const box = await img.boundingBox();
    expect(box?.width ?? 0).toBeGreaterThan((box?.height ?? 0) * 5);
    await expect(bars.locator(".min")).toHaveText("273");
    await expect(bars.locator(".max")).toHaveText("305");
    await expect(bars.locator(".units")).toHaveText("K");
    // interior ticks sit on round numbers
    await expect(bars.locator(".tick")).toHaveText(["280", "290", "300"]);
    await setLayer(panel, NAME, false);
    await expect(bars).toHaveCount(0);
  });

  test("changing the style range or scale updates the labels", async ({ page }) => {
    await openApp(page);
    await clearLayers(page);
    const panel = await openList(page);
    await setLayer(panel, NAME, true);
    const bars = panel.locator("ul.results cw-palette-bar");
    await setStyle(page, { range: [0, 32] });
    await expect(bars.locator(".min")).toHaveText("0");
    await expect(bars.locator(".max")).toHaveText("32");
    await expect(bars.getByRole("img")).toHaveAttribute("aria-label", "Palette: 0 to 32 kelvin");
    await setStyle(page, { range: [1, 100], scale: "log" });
    await expect(bars.locator(".tick")).toHaveText(["10"]);
    await expect(bars.getByRole("img")).toHaveAttribute("aria-label", /logarithmic/);
    await setStyle(page, { palette: "greyscale" });
    await expect(bars.getByRole("img")).toHaveCSS("background-image", /rgb\(0, 0, 0\)/);
  });

  test("fits the panel and passes an axe scan", async ({ page }) => {
    await openApp(page);
    await clearLayers(page);
    const panel = await openList(page);
    await setLayer(panel, NAME, true);
    const img = panel.locator("ul.results cw-palette-bar").getByRole("img");
    const [b, p] = await Promise.all([img.boundingBox(), panel.boundingBox()]);
    expect(b && p && b.x + b.width <= p.x + p.width + 1).toBe(true);
    expect(b?.width ?? 0).toBeGreaterThan(150);
    const res = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
    expect(res.violations.filter((v) => v.impact === "serious" || v.impact === "critical")).toEqual([]);
  });

  test("the eye toggle shows the palette bar and tool row, and off removes the layer from the URL", async ({
    page,
  }) => {
    await openApp(page);
    await clearLayers(page);
    const panel = await openList(page);
    const toggle = layerToggle(panel, NAME);
    await expect(toggle).toHaveAttribute("aria-pressed", "false");
    await expect(panel.locator(".layer-tools")).toHaveCount(0);
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-pressed", "true");
    await expect(toggle).toHaveAccessibleName(`Show ${NAME} on map`);
    const row = panel.locator("li.row", { has: layerToggle(page, NAME) });
    await expect(row.locator("cw-palette-bar")).toBeVisible();
    // Both the colour bar and the tool row's button open the palette editor.
    await expect(row.getByRole("button", { name: `Edit palette: ${NAME}` })).toHaveCount(2);
    await expect(row.locator('.layer-tools [data-tool="palette"]')).toBeVisible();
    await expect(row.getByRole("button", { name: `Download data: ${NAME}` })).toBeVisible();
    await expect.poll(() => new URL(page.url()).search).toContain("l=sst-mur");
    // keyboard: the toggle is one tab stop and Space toggles it
    await toggle.focus();
    await page.keyboard.press("Space");
    await expect(toggle).toHaveAttribute("aria-pressed", "false");
    await expect.poll(() => new URL(page.url()).search).not.toContain("sst-mur");
    await expect(row.locator(".layer-tools")).toHaveCount(0);
  });

  test("an open row (palette bar and tools) keeps the (i) button top right and fits the drawer", async ({
    page,
  }) => {
    await openApp(page);
    await clearLayers(page);
    const panel = await openList(page);
    await setLayer(panel, NAME, true);
    const row = panel.locator("li.row", { has: layerToggle(page, NAME) });
    await expect(row.locator(".layer-tools")).toBeVisible();
    const [r, i, t, p] = await Promise.all([
      row.boundingBox(),
      row.locator("button.info").boundingBox(),
      row.locator(".layer-tools").boundingBox(),
      panel.boundingBox(),
    ]);
    expect(r && i && t && p).toBeTruthy();
    expect(i!.y - r!.y).toBeLessThanOrEqual(12); // still on the first line
    expect(r!.x + r!.width - (i!.x + i!.width)).toBeLessThanOrEqual(8);
    expect(t!.y).toBeGreaterThanOrEqual(i!.y + i!.height - 1); // tools sit below the first line
    expect(t!.x + t!.width).toBeLessThanOrEqual(p!.x + p!.width + 1); // no horizontal overflow
    for (const b of await row.locator("button").all()) {
      const bb = await b.boundingBox();
      expect(bb!.x + bb!.width).toBeLessThanOrEqual(p!.x + p!.width + 1);
    }
    const res = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
    expect(res.violations.filter((v) => v.impact === "serious" || v.impact === "critical")).toEqual([]);
  });

  test("an open row fits a 320px wide screen and its touch targets are at least 44px", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await openApp(page);
    await clearLayers(page);
    const panel = await openList(page);
    await setLayer(panel, NAME, true);
    const row = panel.locator("li.row", { has: layerToggle(page, NAME) });
    await expect(row.locator(".layer-tools")).toBeVisible();
    const overflow = await panel.evaluate((el) => {
      const rr = el.shadowRoot!.querySelector("li.row.on")!.getBoundingClientRect();
      const bad = [...el.shadowRoot!.querySelectorAll("li.row.on button")].filter(
        (b) => b.getBoundingClientRect().right > rr.right + 1,
      );
      return bad.length;
    });
    expect(overflow).toBe(0);
    const coarse = await page.evaluate(() => matchMedia("(pointer: coarse)").matches);
    if (coarse) {
      const t = await layerToggle(row, NAME).boundingBox();
      expect(t!.height).toBeGreaterThanOrEqual(44);
    }
  });

  test("a layer without a colour scale stays compact", async ({ page }) => {
    await openApp(page);
    await clearLayers(page);
    await page.keyboard.press("l");
    const panel = page.locator("cw-layers-panel");
    await panel.getByRole("searchbox").fill("true color");
    const box = panel.locator("button.pick").first();
    await box.click();
    await expect(box).toHaveAttribute("aria-pressed", "true");
    await expect(panel.locator("cw-palette-bar:not([hidden])")).toHaveCount(0);
  });

  test.describe("active layer in the list", () => {
    test.skip(({ viewport }) => (viewport?.width ?? 0) <= 640, "desktop drawer layout");

    test("opens on the active layer, shows its palette, and keeps the (i) button pinned right", async ({
      page,
    }) => {
      await openApp(page, "?l=sst-mur");
      const panel = page.locator("cw-layers-panel");
      if (!(await panel.isVisible())) await page.keyboard.press("l");
      await expect(panel).toBeVisible();
      const row = panel.locator("li.row", { has: layerToggle(page, NAME) });
      await expect(layerToggle(row, NAME)).toHaveAttribute("aria-pressed", "true");
      await expect(row.locator("cw-palette-bar")).toBeVisible();
      // let the scroll-into-view (after the bar rendered) settle
      await expect
        .poll(async () => {
          const [r, p, bar] = await Promise.all([
            row.boundingBox(),
            panel.boundingBox(),
            row.locator("cw-palette-bar").boundingBox(),
          ]);
          if (!r || !p || !bar) return false;
          return r.y >= p.y && bar.y + bar.height <= p.y + p.height + 1;
        })
        .toBe(true);

      const sibling = panel
        .locator("details[open] > ul > li.row", { hasNot: page.locator("cw-palette-bar") })
        .filter({ has: page.locator("button.info") })
        .first();
      const [ar, ai, ir, ii] = await Promise.all([
        row.boundingBox(),
        row.locator("button.info").boundingBox(),
        sibling.boundingBox(),
        sibling.locator("button.info").boundingBox(),
      ]);
      expect(ar && ai && ir && ii).toBeTruthy();
      expect(Math.abs(ai!.x + ai!.width - (ii!.x + ii!.width))).toBeLessThanOrEqual(1);
      expect(ar!.x + ar!.width - (ai!.x + ai!.width)).toBeLessThanOrEqual(8);
      // the colour bar sits on its own line under the first line
      const bar = await row.locator("cw-palette-bar").boundingBox();
      expect(bar!.y).toBeGreaterThanOrEqual(ai!.y + ai!.height - 1);
    });
  });
});
