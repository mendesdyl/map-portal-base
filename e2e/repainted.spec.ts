// A layer drawn by a repainted service (here NASA GIBS, on fixtures): our palette, our range, no refetch.
import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { colourer } from "../src/map/repaint";
import { editLayer, openApp, prepare } from "./helpers";
import { makePng } from "./png";

const ID = "sst-mur"; // Turbo, 273 to 305 K, linear
const RANGE: [number, number] = [273, 305];
const URL_Q = `?v=-68,23,3&d=2026-12-10&l=${ID}`;
const palettes = JSON.parse(readFileSync("public/config/palettes.json", "utf8")) as {
  palettes: Array<{ id: string; stops: string[] }>;
};
const turbo = palettes.palettes.find((p) => p.id === "turbo")!.stops;

// The GIBS class [20.00, 20.15) degrees C has this colour.
const GIBS_RGB = [10, 200, 30] as const;
const VALUE = 20.075 + 273.15;
const tile = makePng(256, () => [...GIBS_RGB, 255]);
const xml = `<ColorMaps><ColorMap><Entries>
<ColorMapEntry rgb="0,0,0" transparent="true" nodata="true"/>
<ColorMapEntry rgb="${GIBS_RGB.join(",")}" transparent="false" value="[20.00,20.15)"/>
<ColorMapEntry rgb="200,0,0" transparent="false" value="[20.15,20.30)"/>
</Entries></ColorMap></ColorMaps>`;

const expected = (range: [number, number]): number[] => {
  const c = colourer({
    stops: turbo,
    range,
    scale: "linear",
    outside: { below: "default", above: "default" },
  })(VALUE);
  return [c & 255, (c >> 8) & 255, (c >> 16) & 255];
};

async function route(page: Page): Promise<string[]> {
  const tiles: string[] = [];
  const cors = { "access-control-allow-origin": "*" };
  // Nothing but the app and the fixtures, so the map canvas stays readable and holds only this layer.
  await page.route(/^https:\/\//, (r) => r.abort());
  await prepare(page);
  await editLayer(page, "gridded", ID, (layer) => {
    layer.source = {
      type: "gibs-wmts",
      url: "https://gibs.earthdata.nasa.gov/wmts/test/{YYYY}-{MM}-{DD}/{z}/{y}/{x}.png",
      layer: "test",
      maxZoom: 7,
      colormap: "https://gibs.earthdata.nasa.gov/colormaps/test.xml",
      units: { offset: 273.15 },
      time: { step: "P1D" },
    };
  });
  await page.route("**/gibs.earthdata.nasa.gov/colormaps/test.xml", (r) =>
    r.fulfill({ headers: cors, contentType: "text/xml", body: xml }),
  );
  await page.route("**/gibs.earthdata.nasa.gov/wmts/test/**", (r) => {
    tiles.push(r.request().url());
    return r.fulfill({ headers: cors, contentType: "image/png", body: tile });
  });
  return tiles;
}

/** RGB at the middle of the map. */
const centre = (page: Page) =>
  page.evaluate(() => {
    for (const c of document.querySelectorAll<HTMLCanvasElement>("#map canvas")) {
      const p = c.getContext("2d")?.getImageData(c.width / 2, c.height / 2, 1, 1).data;
      if (p && p[3]) return [p[0], p[1], p[2]];
    }
    return null;
  });

test("a GIBS-drawn layer uses our palette, repaints without refetching and answers a click", async ({
  page,
}) => {
  const tiles = await route(page);
  await openApp(page, URL_Q);
  await expect.poll(() => centre(page)).toEqual(expected(RANGE));
  expect(tiles[0]).toContain("/2026-12-10/");

  const fetched = tiles.length;
  await page.evaluate(() => {
    const { store } = (
      window as unknown as {
        __mp: { store: { update(fn: (s: { layers: object[] }) => object): void } };
      }
    ).__mp;
    store.update((s) => ({ ...s, layers: s.layers.map((l) => ({ ...l, range: [290, 296] })) }));
  });
  await expect.poll(() => centre(page)).toEqual(expected([290, 296]));
  expect(expected([290, 296])).not.toEqual(expected(RANGE));
  expect(tiles.length).toBe(fetched);

  const box = (await page.locator("#map").boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  const popup = page.locator("mp-point-popup");
  await expect(popup.getByText("about 293.2")).toBeVisible();
  await expect(popup.getByText("(293.15 to 293.3)")).toBeVisible();
  await expect(popup.getByText(/^From .*GIBS/)).toBeVisible();
});

test("a view across the date line asks for real tile columns and fills both sides", async ({ page }) => {
  const tiles = await route(page);
  await openApp(page, URL_Q.replace("v=-68,23,3", "v=-179,23,4"));
  await expect.poll(() => centre(page)).toEqual(expected(RANGE));
  const columns = new Set(tiles.map((u) => Number(/\/(-?\d+)\.png$/.exec(u)![1])));
  expect(Math.min(...columns)).toBeGreaterThanOrEqual(0);
  expect(Math.max(...columns)).toBeLessThan(16); // zoom 4 has 16 columns
  expect([...columns]).toEqual(expect.arrayContaining([0, 15])); // the two sides of the line
});

test("a failed square is said to be missing at its zoom level, also when the map comes back to it", async ({
  page,
}) => {
  await prepare(page);
  let asked = 0;
  // One tile of level 4, north east of the middle.
  await page.route(/\/Test_Sea_Level\/.*\/4\/6\/8\.png$/, (route) => {
    asked++;
    return route.fulfill({ status: 500, headers: { "access-control-allow-origin": "*" }, body: "" });
  });
  await openApp(page, "?d=2026-12-10&l=level&v=0,20,4");
  const missing = page.locator("mp-status").getByText("parts of it could not load (HTTP 500)");
  await expect(missing).toBeVisible();
  const zoomTo = (zoom: number) =>
    page.evaluate((zoom) => {
      type State = { view: object };
      const mp = (window as unknown as { __mp: { store: { update(f: (s: State) => State): void } } }).__mp;
      mp.store.update((s) => ({ ...s, view: { ...s.view, zoom } }));
    }, zoom);
  await zoomTo(6);
  await expect(missing).toHaveCount(0);
  const before = asked;
  await zoomTo(4);
  await expect(missing).toBeVisible();
  expect(asked, "the map does not ask for it again").toBe(before);
});

for (const [what, status, part, said] of [
  ["one tile failed", 500, /\/4\/6\/8\.png$/, "parts of it could not load (HTTP 500)"],
  ["every tile failed", 500, /\.png$/, "could not load (HTTP 500)"],
  ["there is no tile", 404, /\.png$/, "has no data for 10 Dec 2026"],
] as const) {
  test(`back at a day of which ${what}, that is said again`, async ({ page }) => {
    await prepare(page);
    const asked: string[] = [];
    const refused = new Set<string>();
    await page.route(/\/Test_Sea_Level\/.*2026-12-10.*\.png$/, (route) => {
      const address = route.request().url();
      asked.push(address);
      if (!part.test(address)) return route.fallback();
      refused.add(address);
      return route.fulfill({ status, headers: { "access-control-allow-origin": "*" }, body: "" });
    });
    await openApp(page, "?d=2026-12-10&l=level&v=0,20,4");
    const message = page.locator(status === 404 ? "mp-nodata-notice .notice" : "mp-status").getByText(said);
    await expect(message).toBeVisible();
    const show = (end: string) =>
      page.evaluate((end) => {
        type State = { when: object };
        const mp = (window as unknown as { __mp: { store: { update(f: (s: State) => State): void } } }).__mp;
        mp.store.update((s) => ({ ...s, when: { ...s.when, end } }));
      }, end);
    await show("2026-12-09");
    await expect(message).toHaveCount(0);
    const first = [...asked];
    await show("2026-12-10");
    await expect(message).toBeVisible();
    // The server is asked at the same addresses as before, and only for what did not come.
    const again = asked.slice(first.length);
    expect(again.length).toBeGreaterThan(0);
    expect(again.filter((a) => !first.includes(a) || !refused.has(a))).toEqual([]);
  });
}
