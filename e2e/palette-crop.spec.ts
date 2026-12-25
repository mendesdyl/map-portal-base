import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { colourer } from "../src/map/repaint";
import { editLayer, openApp, openOnTheMap, prepare, waitForRender } from "./helpers";
import { makePng } from "./png";

const TITLE = "Sea surface temperature, daily 1 km"; // Turbo, 273 to 305 K, linear
const URL_Q = "?v=-68,23,3&d=2026-12-10&l=sst-mur";
const TILES = "**/GHRSST_L4_MUR_Sea_Surface_Temperature/default/**";

// Two classes of the colour map: 293.2 K, inside the crop the tests use (290 to 300), and 278.2 K, outside it.
const INSIDE = { rgb: [10, 200, 30] as const, value: 20.075 + 273.15 };
const OUTSIDE = { rgb: [200, 10, 30] as const, value: 5.075 + 273.15 };
const colormap = `<ColorMaps><ColorMap><Entries>
<ColorMapEntry rgb="${OUTSIDE.rgb.join(",")}" transparent="false" value="[5.00,5.15)"/>
<ColorMapEntry rgb="${INSIDE.rgb.join(",")}" transparent="false" value="[20.00,20.15)"/>
</Entries></ColorMap></ColorMaps>`;
// Left half of every tile inside the crop, right half outside.
const tile = makePng(256, (x) => [...(x < 128 ? INSIDE : OUTSIDE).rgb, 255]);
const palettes = JSON.parse(readFileSync("public/config/palettes.json", "utf8")) as {
  palettes: Array<{ id: string; stops: string[] }>;
};
/** The layer's own colour of a value, on its full range. */
const painted = (value: number): [number, number, number] => {
  const c = colourer({
    stops: palettes.palettes.find((p) => p.id === "turbo")!.stops,
    range: [273, 305],
    scale: "linear",
    outside: { below: "default", above: "default" },
  })(value);
  return [c & 255, (c >> 8) & 255, (c >> 16) & 255];
};
const COLOUR = painted(INSIDE.value);
const HIDDEN = painted(OUTSIDE.value);

const layerField = async (page: Page, key: string) =>
  page.evaluate((k) => {
    const raw = new URL(location.href).searchParams.getAll("l").join(";");
    return new RegExp(`:${k}=([^:;]*)`).exec(raw)?.[1] ?? null;
  }, key);

/** Answer the layer's tiles and colour map with the fixtures above, and record the tile addresses. */
async function routeTiles(page: Page): Promise<string[]> {
  const urls: string[] = [];
  const headers = { "access-control-allow-origin": "*" };
  await page.route("**/colormaps/v1.3/GHRSST_Sea_Surface_Temperature.xml", (r) =>
    r.fulfill({ headers, contentType: "text/xml", body: colormap }),
  );
  await page.route(TILES, (route) => {
    urls.push(route.request().url());
    return route.fulfill({ headers, contentType: "image/png", body: tile });
  });
  return urls;
}

async function openEditor(page: Page, query: string, title = TITLE) {
  await openApp(page, query);
  const section = await openOnTheMap(page);
  await section
    .locator('button[data-tool="palette"]')
    .and(section.getByRole("button", { name: `Edit palette: ${title}` }))
    .click();
  const win = page.locator("cw-palette-window");
  await expect(win).toBeVisible();
  return win;
}

test.describe("palette crop", () => {
  test("Crop keeps the colour range and the URL gets c=; Stretch returns the window as the range", async ({
    page,
  }) => {
    const urls = await routeTiles(page);
    const win = await openEditor(page, URL_Q);
    const fetched = urls.length;
    expect(fetched).toBeGreaterThan(0);
    await expect(win.getByRole("radio", { name: "Stretch colours" })).toBeChecked();
    await win.getByRole("radio", { name: "Crop (keep colours)" }).check();
    await expect(win.getByText("Values outside the crop are not drawn.")).toBeVisible();
    await expect(win.getByRole("group", { name: "Below minimum" })).toHaveCount(0);

    await win.locator('[data-field="min"]').fill("290");
    await win.locator('[data-field="min"]').press("Enter");
    await win.locator('[data-field="max"]').fill("300");
    await win.locator('[data-field="max"]').press("Enter");
    await expect.poll(() => layerField(page, "c")).toBe("290,300");
    expect(await layerField(page, "r")).toBeNull(); // the colours stay on the default 273..305
    await expect(win.getByRole("slider", { name: "Minimum" })).toHaveAttribute("aria-valuenow", "290");
    await expect(win.getByRole("slider", { name: "Maximum" })).toHaveAttribute("aria-valuenow", "300");

    // keyboard moves the window's handle, not the colour range
    await win.getByRole("slider", { name: "Maximum" }).focus();
    await page.keyboard.press("ArrowLeft");
    await expect.poll(() => layerField(page, "c")).toMatch(/^290,299\.\d+$/);
    expect(await layerField(page, "r")).toBeNull();
    await win.locator('[data-field="max"]').fill("300");
    await win.locator('[data-field="max"]').press("Enter");
    await expect.poll(() => layerField(page, "c")).toBe("290,300");

    await win.getByRole("radio", { name: "Stretch colours" }).check();
    await expect.poll(() => layerField(page, "c")).toBeNull();
    await expect.poll(() => layerField(page, "r")).toBe("290,300");
    await expect(win.getByRole("group", { name: "Below minimum" })).toBeVisible();
    await expect(win.getByRole("slider", { name: "Minimum" })).toHaveAttribute("aria-valuenow", "290");

    // and back: the colour range returns to the layer default, the window stays
    await win.getByRole("radio", { name: "Crop (keep colours)" }).check();
    await expect.poll(() => layerField(page, "c")).toBe("290,300");
    await expect.poll(() => layerField(page, "r")).toBeNull();

    // Reset clears the crop too
    await win.getByRole("button", { name: "Reset" }).click();
    await expect.poll(() => layerField(page, "c")).toBeNull();
    await expect(win.getByRole("radio", { name: "Stretch colours" })).toBeChecked();
    expect(urls.length, "the tiles are painted again, not fetched again").toBe(fetched);
  });

  test("a c= link opens in Crop mode and the layer's colour bar shows the cropped part", async ({ page }) => {
    await routeTiles(page);
    const win = await openEditor(page, `${URL_Q}:c=290,300`);
    await expect(win.getByRole("radio", { name: "Crop (keep colours)" })).toBeChecked();
    await expect(win.getByRole("slider", { name: "Minimum" })).toHaveAttribute("aria-valuetext", "290 K");
    await expect(win.getByText("16.85 °C to 26.85 °C").first()).toBeVisible();
    const bar = page.locator("cw-active-section").locator("cw-palette-bar .bar").first();
    await expect(bar).toHaveAttribute("aria-label", /cropped\): 290 to 300/);
  });

  test("the option is not offered for a layer whose service paints its colours", async ({ page }) => {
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
    const win = await openEditor(
      page,
      "?v=-98,40,4&d=2026-12-10&l=land-cover",
      "Land cover, United States (2001)",
    );
    await expect(win.getByRole("slider", { name: "Maximum" })).toBeVisible();
    await expect(win.getByText("When narrowing the range")).toHaveCount(0);
    await expect(win.getByRole("radio", { name: "Stretch colours" })).toHaveCount(0);
  });

  test("the window passes axe in crop mode", async ({ page }) => {
    await routeTiles(page);
    const win = await openEditor(page, `${URL_Q}:c=290,300`);
    await expect(win.getByRole("radio", { name: "Crop (keep colours)" })).toBeChecked();
    const res = await new AxeBuilder({ page })
      .include("cw-palette-window")
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(res.violations.filter((v) => v.impact === "serious" || v.impact === "critical")).toEqual([]);
  });
});

/** Open the app with only the map showing, so a clip of the page is a clip of the map. */
async function openMapOnly(page: Page, query: string) {
  await openApp(page, query);
  await page.addStyleTag({ content: "cw-app, .ol-control { visibility: hidden !important }" });
  await waitForRender(page);
}

/** Screenshot a map area in CSS pixels and decode it inside the page (same origin, so not tainted). */
async function pixels(page: Page, clip: { x: number; y: number; width: number; height: number }) {
  const png = await page.screenshot({ clip, scale: "css" });
  return page.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const c = document.createElement("canvas");
    c.width = img.width;
    c.height = img.height;
    const ctx = c.getContext("2d")!;
    ctx.drawImage(img, 0, 0);
    return {
      w: img.width,
      h: img.height,
      data: Array.from(ctx.getImageData(0, 0, img.width, img.height).data),
    };
  }, png.toString("base64"));
}

const near = (p: number[], i: number, c: number[], tol = 6) =>
  [0, 1, 2].every((k) => Math.abs((p[i + k] as number) - (c[k] as number)) <= tol);

test.describe("palette crop compositing (pixels)", () => {
  test("original colours only inside the crop, nothing outside it; opacity applied once", async ({
    page,
  }) => {
    await routeTiles(page);
    const clip = { x: 60, y: 200, width: 256, height: 96 };
    const place = (extra: string) => `?v=-68,23,3&d=2026-12-10&l=sst-mur${extra}&bm=esri-dark-gray`;

    // layer hidden: just the basemap
    await openMapOnly(page, place(":h=1:c=290,300"));
    const base = await pixels(page, clip);

    await openMapOnly(page, place(":c=290,300"));
    const full = await pixels(page, clip);
    let colourPx = 0;
    let hiddenPx = 0;
    let basePx = 0;
    for (let i = 0; i < full.data.length; i += 4) {
      if (near(full.data, i, COLOUR, 3)) colourPx++;
      else if (near(full.data, i, base.data.slice(i, i + 3), 3)) basePx++;
      if (near(full.data, i, HIDDEN, 3)) hiddenPx++;
    }
    const total = full.w * full.h;
    expect(hiddenPx, "a value outside the crop must never show").toBe(0);
    expect(colourPx / total).toBeGreaterThan(0.4);
    expect(colourPx / total).toBeLessThan(0.6);
    expect(basePx / total).toBeGreaterThan(0.4); // the rest is the basemap showing through

    // 50 % opacity: blended once with what is below
    await openMapOnly(page, place(":o=50:c=290,300"));
    const half = await pixels(page, clip);
    let blended = 0;
    let squared = 0;
    let checked = 0;
    for (let i = 0; i < half.data.length; i += 4) {
      if (near(half.data, i, base.data.slice(i, i + 3), 2)) continue; // untouched basemap
      checked++;
      const once = [0, 1, 2].map((k) => 0.5 * (COLOUR[k] as number) + 0.5 * (base.data[i + k] as number));
      const twice = [0, 1, 2].map((k) => 0.25 * (COLOUR[k] as number) + 0.75 * (base.data[i + k] as number));
      if (near(half.data, i, once, 4)) blended++;
      if (near(half.data, i, twice, 4)) squared++;
    }
    expect(checked / total).toBeGreaterThan(0.4);
    expect(blended / checked).toBeGreaterThan(0.95);
    expect(squared / checked).toBeLessThan(0.05);
  });

  test("turning crop off restores the plain colour layer", async ({ page }) => {
    await routeTiles(page);
    const clip = { x: 60, y: 200, width: 256, height: 96 };
    await openMapOnly(page, "?v=-68,23,3&d=2026-12-10&l=sst-mur:c=290,300");
    await page.evaluate(() => {
      const { store } = (
        window as unknown as {
          __cw: { store: { update(f: (s: { layers: object[] }) => object): void } };
        }
      ).__cw;
      store.update((s) => ({ ...s, layers: s.layers.map((l) => ({ ...l, crop: undefined })) }));
    });
    await waitForRender(page);
    const px = await pixels(page, clip);
    const share = (c: number[]) => {
      let n = 0;
      for (let i = 0; i < px.data.length; i += 4) if (near(px.data, i, c, 3)) n++;
      return n / (px.w * px.h);
    };
    expect(share(COLOUR)).toBeGreaterThan(0.4);
    expect(share(COLOUR) + share(HIDDEN)).toBeGreaterThan(0.95);
  });
});
