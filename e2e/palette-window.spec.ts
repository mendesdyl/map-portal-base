import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { editLayer, onTheMap, openApp, openOnTheMap, prepare } from "./helpers";

const TITLE = "Sea surface temperature, daily 1 km"; // palette Turbo, 273 to 305 kelvin, linear
const URL_Q = "?v=-68,23,3&d=2026-12-10&l=sst-mur";

const layerField = async (page: Page, key: string) =>
  page.evaluate((k) => {
    const raw = new URL(location.href).searchParams.getAll("l").join(";");
    return new RegExp(`:${k}=([^:;]*)`).exec(raw)?.[1] ?? null;
  }, key);

/** RGB at the middle of the map. */
const centre = (page: Page) =>
  page.evaluate(() => {
    for (const c of document.querySelectorAll<HTMLCanvasElement>("#map canvas")) {
      const p = c.getContext("2d")?.getImageData(c.width / 2, c.height / 2, 1, 1).data;
      if (p && p[3]) return [p[0], p[1], p[2]];
    }
    return null;
  });

async function openWindow(page: Page, query = URL_Q, title = TITLE) {
  await openApp(page, query);
  const section = await openOnTheMap(page);
  // The card's tool row button (the colour bar above it opens the same window).
  const btn = section
    .locator('button[data-tool="palette"]')
    .and(section.getByRole("button", { name: `Edit palette: ${title}` }));
  await btn.click();
  const win = page.locator("mp-palette-window");
  await expect(win).toBeVisible();
  return { btn, win };
}

test.describe("palette window", () => {
  test("opens from the card, edits the range and palette through the URL, resets, and closes with Esc", async ({
    page,
  }) => {
    const { btn, win } = await openWindow(page);
    await expect(win.getByRole("dialog", { name: `Palette: ${TITLE}` })).toBeVisible();
    // the old inline controls are gone
    await expect(onTheMap(page).getByText("Data range")).toHaveCount(0);

    const max = win.getByRole("slider", { name: "Maximum" });
    const min = win.getByRole("slider", { name: "Minimum" });
    await expect(min).toBeFocused();
    await expect(max).toHaveAttribute("aria-valuenow", "305");
    await expect(max).toHaveAttribute("aria-valuetext", "305 K");
    await expect(min).toHaveAttribute("aria-valuetext", "273 K");

    await max.focus();
    await page.keyboard.press("Shift+ArrowLeft");
    await expect(max).toHaveAttribute("aria-valuenow", /^30[0-9.]+$/);
    await expect(win.locator('[data-field="max"]')).not.toHaveValue("305");
    await expect.poll(() => layerField(page, "r"), { timeout: 3000 }).toMatch(/^273,30\d/);

    await page.keyboard.press("Home"); // cannot cross the minimum
    const lo = Number(await min.getAttribute("aria-valuenow"));
    expect(Number(await max.getAttribute("aria-valuenow"))).toBeGreaterThan(lo);

    await win.getByRole("button", { name: "Greyscale" }).click();
    await expect.poll(() => layerField(page, "p")).toBe("greyscale");
    await win.locator('[data-field="max"]').fill("300");
    await win.locator('[data-field="max"]').press("Enter");
    await expect(max).toHaveAttribute("aria-valuenow", "300");
    await win.locator('[data-field="min"]').fill("280");
    await win.locator('[data-field="min"]').press("Enter");
    await expect(min).toHaveAttribute("aria-valuenow", "280");

    await win.getByRole("button", { name: "Reset" }).click();
    await expect.poll(() => layerField(page, "p")).toBeNull();
    await expect.poll(() => layerField(page, "r")).toBeNull();
    await expect(max).toHaveAttribute("aria-valuenow", "305");

    await page.keyboard.press("Escape");
    await expect(win).toHaveCount(0);
    await expect(btn).toBeFocused();
  });

  test("dragging a handle moves it and updates the URL", async ({ page, isMobile }) => {
    test.skip(isMobile, "pointer drag is covered on desktop");
    const { win } = await openWindow(page);
    const max = win.getByRole("slider", { name: "Maximum" });
    const box = (await max.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x - 60, box.y + box.height / 2, { steps: 5 });
    await page.mouse.up();
    expect(Number(await max.getAttribute("aria-valuenow"))).toBeLessThan(305);
    await expect.poll(() => layerField(page, "r")).not.toBeNull();
  });

  test("passes an axe scan", async ({ page }) => {
    const { win } = await openWindow(page);
    await expect(win).toBeVisible();
    const res = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
    const bad = res.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
    expect(bad.map((v) => `${v.id}: ${v.nodes[0]?.html}`)).toEqual([]);
  });

  test("outside-the-range controls set the URL and repaint the map, and Reset clears them", async ({
    page,
  }) => {
    // The value in the middle of the map (288.7 K) is above this range: black by default.
    const { win } = await openWindow(page, `${URL_Q}:r=273,280`);
    await expect.poll(() => centre(page)).toEqual([0, 0, 0]);
    await win
      .getByRole("group", { name: "Above maximum" })
      .getByRole("radio", { name: "Transparent" })
      .check();
    await expect.poll(() => layerField(page, "x")).toBe("dt");
    await expect.poll(() => centre(page)).not.toEqual([0, 0, 0]); // the basemap shows through
    await win.getByRole("button", { name: "Reset" }).click();
    await expect.poll(() => layerField(page, "x")).toBeNull();
    await expect(
      win.getByRole("group", { name: "Above maximum" }).getByRole("radio", { name: /Black/ }),
    ).toBeChecked();
  });

  test("a layer whose service paints its colours gets no such controls", async ({ page }) => {
    await prepare(page);
    await editLayer(page, "reference", "land-cover", (layer) => {
      layer.style = {
        palette: "turbo",
        min: 0,
        max: 100,
        scale: "linear",
        sliderMin: 0,
        sliderMax: 100,
        units: "K",
      };
    });
    const { win } = await openWindow(
      page,
      "?v=-98,40,4&d=2026-12-10&l=land-cover",
      "Land cover, United States (2001)",
    );
    await expect(win.getByRole("slider", { name: "Maximum" })).toBeVisible();
    await expect(win.getByRole("group", { name: "Above maximum" })).toHaveCount(0);
  });
});

const box = async (loc: Locator) => (await loc.boundingBox())!;

test.describe("palette window docking", () => {
  const GAP = 10; // app.json ui.windows.palette.gap
  for (const [width, height] of [
    [1280, 800],
    [900, 700],
  ] as const) {
    test(`sits beside the layer list at ${width}x${height} and docks again after a drag`, async ({
      page,
      isMobile,
    }) => {
      test.skip(isMobile, "desktop layout");
      await page.setViewportSize({ width, height });
      const { win, btn } = await openWindow(page);
      const dialog = win.locator('[data-window="palette"]');
      const drawer = page.locator("#drawer");
      const check = async () => {
        const d = await box(drawer);
        const w = await box(dialog);
        expect(Math.abs(w.x - (d.x + d.width + GAP))).toBeLessThanOrEqual(1);
        expect(Math.abs(w.y - d.y)).toBeLessThanOrEqual(1);
        expect(Math.abs(w.height - d.height)).toBeLessThanOrEqual(1);
        expect(Math.abs(w.width - d.width)).toBeLessThanOrEqual(1);
      };
      await check();
      await page.screenshot({ path: `test-results/palette-dock-${width}.png` });

      // drag it away by the title bar, close, reopen: docked again
      const title = await box(win.getByRole("heading", { level: 3 }));
      await page.mouse.move(title.x + 20, title.y + title.height / 2);
      await page.mouse.down();
      await page.mouse.move(title.x + 120, title.y + 160, { steps: 5 });
      await page.mouse.up();
      expect(Math.abs((await box(dialog)).y - (await box(drawer)).y)).toBeGreaterThan(50);
      await page.keyboard.press("Escape");
      await expect(win).toHaveCount(0);
      await btn.click();
      await expect(win).toBeVisible();
      await check();
    });
  }

  for (const width of [320, 375]) {
    test(`covers the layer list exactly at ${width}px wide and closing returns focus`, async ({
      page,
      isMobile,
    }) => {
      test.skip(!isMobile, "phone layout");
      await page.setViewportSize({ width, height: 700 });
      const { win, btn } = await openWindow(page);
      const dialog = win.locator('[data-window="palette"]');
      const d = await box(page.locator("#drawer"));
      const w = await box(dialog);
      for (const k of ["x", "y", "width", "height"] as const)
        expect(Math.abs(w[k] - d[k]), k).toBeLessThanOrEqual(1);
      await page.screenshot({ path: `test-results/palette-dock-phone-${width}.png` });
      // controls inside are touch sized and the close button is reachable
      const close = await box(win.getByRole("button", { name: "Close palette editor" }));
      expect(close.width).toBeGreaterThanOrEqual(44);
      expect(close.height).toBeGreaterThanOrEqual(44);
      const rail = await box(page.locator(".rail"));
      expect(w.y).toBeGreaterThanOrEqual(rail.y + rail.height - 1);
      await win.getByRole("button", { name: "Close palette editor" }).click();
      await expect(win).toHaveCount(0);
      await expect(btn).toBeFocused();
    });
  }
});

test.describe("palette window handle tooltips", () => {
  test("hover shows the bound with its units and keys update it live; Esc hides it first", async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, "hover");
    const { win } = await openWindow(page);
    const max = win.getByRole("slider", { name: "Maximum" });
    const tip = win.getByRole("tooltip");
    await expect(tip).toBeHidden();
    const b = await box(max);
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await expect(tip).toBeVisible();
    await expect(tip).toHaveText("305 K");
    await expect(max).toHaveAttribute("aria-describedby", /./);
    await page.screenshot({ path: "test-results/palette-tooltip.png" });
    // beside the handle (above, or below when there is no room under the title bar), never over it or the title
    const t = await box(tip);
    expect(t.y + t.height <= b.y + 1 || t.y >= b.y + b.height - 1).toBe(true);
    const title = await box(win.locator("mp-float-window .bar").first());
    expect(t.y).toBeGreaterThanOrEqual(title.y + title.height - 1);
    await page.mouse.move(b.x + 400, b.y + 300);
    await expect(tip).toBeHidden();

    await max.focus();
    await page.keyboard.press("ArrowLeft");
    await expect(tip).toBeVisible();
    await expect(tip).not.toHaveText("305 K");
    await expect(tip).toHaveText(/^\s*\d+(\.\d+)? K\s*$/);
    await page.keyboard.press("Escape");
    await expect(tip).toBeHidden();
    await expect(win).toBeVisible(); // the first Esc only hid the tooltip
    await page.keyboard.press("Escape");
    await expect(win).toHaveCount(0);
  });
});
