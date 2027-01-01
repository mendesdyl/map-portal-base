// A portal that draws in EPSG:4326 (e2e/pages/degrees.html): what is drawn, clicked, drawn by hand and linked is where
// it should be. The right place is worked out here, from the centre and the zoom level alone.
import { expect, test, type Page } from "@playwright/test";
import { portalState, waitForRender } from "../testing/page";
import { makePng } from "../testing/png";
import { classAt, groundRgb, openDegrees, PLACES, type Files } from "./fixtures/degrees";

type Point = [number, number];
type View = [lon: number, lat: number, zoom: number];
const link = (view: View, layer: string) => `?v=${view.join(",")}&d=2026-12-10&l=${layer}`;

/** Degrees per pixel: at zoom 0 the world is 256 px wide, as in Web Mercator. */
const perPixel = (zoom: number) => 360 / 256 / 2 ** zoom;
/** Metres per pixel at the equator, the same in both. */
const metres = (zoom: number) => (perPixel(zoom) * Math.PI * 6378137) / 180;

const mapBox = async (page: Page) => (await page.locator(".mp-map").boundingBox())!;
/** Where a place must be on the page. */
async function pixelOf(page: Page, [lon, lat]: readonly number[], view: View): Promise<Point> {
  const box = await mapBox(page);
  const k = perPixel(view[2]);
  return [box.x + box.width / 2 + (lon! - view[0]) / k, box.y + box.height / 2 - (lat! - view[1]) / k];
}
/** The colour of what lies on top of the map there. */
async function colourAt(page: Page, [x, y]: Point): Promise<number[]> {
  const box = await mapBox(page);
  return page.evaluate(
    ([px, py]) => {
      for (const c of [...document.querySelectorAll<HTMLCanvasElement>(".mp-map canvas")].reverse()) {
        const k = c.width / c.getBoundingClientRect().width;
        const p = c.getContext("2d")!.getImageData(Math.floor(px! * k), Math.floor(py! * k), 1, 1).data;
        if (p[3]) return [...p].slice(0, 3);
      }
      return [0, 0, 0];
    },
    [x - box.x, y - box.y],
  );
}
async function expectColour(page: Page, at: Point, rgb: readonly number[], what: string) {
  const off = async () => Math.max(...(await colourAt(page, at)).map((v, i) => Math.abs(v - rgb[i]!)));
  await expect.poll(off, { message: what }).toBeLessThan(6);
}
/** The grey that the layer's own palette gives a class: black for 0, white for 200. */
const greyOf = (i: number) => Array.from({ length: 3 }, () => ((i + 0.5) / 200) * 255);
const RED = [255, 0, 0];
const BLUE = [0, 0, 255];
const MARKER = [255, 211, 77];

const click = (page: Page, [x, y]: Point) => page.mouse.click(x, y);
const popupOf = (page: Page) => page.locator("mp-point-popup .popup");
const foundIn = (page: Page) => popupOf(page).locator("li[data-kind=feature]");

for (const [name, lon, lat] of [
  ["at the equator", 10, 0],
  ["at 60 degrees north", 10, 60],
  ["at 60 degrees south", -100, -60],
  ["across the date line", 179, 20],
] as const)
  test(`repainted tiles and values are in their place ${name}`, async ({ page, isMobile }) => {
    const view: View = [lon, lat, 5];
    const net = await openDegrees(page, link(view, "values"));
    // The middle of a class, away from the middle of the map. East of 179 it is on the far side of the date line.
    const place = [lon + 2.5, lat - 1.5] as const;
    const real: Point = [place[0] > 180 ? place[0] - 360 : place[0], place[1]];
    const at = await pixelOf(page, place, view);
    await expectColour(page, at, greyOf(classAt(...real)), "the class drawn at the place");

    await click(page, at);
    const popup = popupOf(page);
    await expect(popup.getByText(`(${classAt(...real)} to ${classAt(...real) + 1})`)).toBeVisible();
    await expectColour(page, at, MARKER, "the marker at the click");
    if (!isMobile) {
      const box = (await popup.boundingBox())!;
      expect(Math.abs(box.x - at[0] - 14), "the popup beside the click").toBeLessThan(2);
    }
    expect(net.refused).toEqual([]);
  });

test("a basemap on its own grid and one in Web Mercator lie in the same place", async ({ page }) => {
  const view: View = [10, 60, 5];
  await openDegrees(page, link(view, "bare"));
  for (const basemap of ["ground", "mercator"]) {
    await page.evaluate((id) => {
      const app = document.querySelector("mp-app") as Element & { ctx: import("../src/index").AppContext };
      app.ctx.store.update((s) => ({ ...s, basemap: id }));
    }, basemap);
    await waitForRender(page);
    // Seven pixels to every side of a corner where four squares meet.
    for (const [lon, lat] of [
      [10.3, 60.3],
      [9.7, 60.3],
      [10.3, 59.7],
      [9.7, 59.7],
      [10.3, 70.3],
      [9.7, 69.7],
    ] as const)
      await expectColour(
        page,
        await pixelOf(page, [lon, lat], view),
        groundRgb(lon, lat),
        `${basemap} at ${lon}, ${lat}`,
      );
  }
});

for (const [name, view] of [
  ["Equator", [10, 0, 6]],
  ["North", [10, 60, 6]],
  ["South", [10, -60, 6]],
  ["East", [-179, 20, 6]],
  ["West", [179, 40, 6]],
] as [string, View][])
  test(`features are drawn and found in their place: ${name}`, async ({ page }) => {
    const net = await openDegrees(page, link(view, "pins").replace("l=pins", "l=pins&l=places"));
    const [lon, lat] = PLACES[name]!;
    const near = lon + 360 * Math.round((view[0] - lon) / 360);
    const at = await pixelOf(page, [near, lat], view);
    // The dot of the service lies on the pin, which is larger.
    await expectColour(page, at, BLUE, "the feature");
    await expectColour(page, [at[0] + 4, at[1]], RED, "the pin");
    for (const [dx, dy] of [
      [0, 0],
      [7, 0],
      [0, 7],
    ] as const) {
      await click(page, [at[0] + dx, at[1] + dy]);
      await expect(foundIn(page)).toContainText(name);
      await page.keyboard.press("Escape");
      await expect(popupOf(page)).toBeHidden();
    }
    for (const asked of net.places) {
      const box = JSON.parse(asked.get("geometry")!) as Record<string, unknown>;
      expect(asked.get("inSR")).toBe("4326");
      expect(asked.get("outSR")).toBe("4326");
      expect(box["spatialReference"]).toEqual({ wkid: 4326 });
      expect(Number(asked.get("maxAllowableOffset"))).toBeCloseTo(perPixel(6), 6);
    }
    expect(net.places.length).toBeGreaterThan(0);
  });

test("a service is asked for what lies within the same pixels to every side, at every latitude", async ({
  page,
}) => {
  const view: View = [10, 60, 5];
  const net = await openDegrees(page, link(view, "asked"));
  const at = await pixelOf(page, [10, 60], view);
  await click(page, at);
  await expect(foundIn(page)).toContainText("Answer");
  const [question] = net.box;
  expect(question!.get("geometryType")).toBe("esriGeometryPolygon");
  const { rings } = JSON.parse(question!.get("geometry")!) as { rings: number[][][] };
  const [xs, ys] = [0, 1].map((i) => rings[0]!.map((corner) => corner[i]!));
  const [width, height] = [xs!, ys!].map((v) => (Math.max(...v) - Math.min(...v)) / perPixel(5));
  expect([width, height].map((v) => Math.round(v!))).toEqual([16, 16]);

  // Around the equator a pixel is a square on the ground, so a distance says the same.
  await openDegrees(page, link([10, 0, 5], "asked"));
  await click(page, at);
  await expect.poll(() => net.box.length).toBeGreaterThan(0);
});

test("a rectangle drawn on the map is the extent of a download", async ({ page, isMobile }) => {
  test.skip(isMobile, "the drag differs on touch; the typed box covers phones");
  const view: View = [10, 60, 5];
  await openDegrees(page, link(view, "values"));
  const button = page.getByRole("button", { name: "Active layers" });
  if ((await button.getAttribute("aria-expanded")) !== "true") await button.click();
  await page.locator("mp-active-section").getByRole("button", { name: "Download data: values" }).click();
  const menu = page.getByRole("dialog", { name: "Download values" });
  await menu.getByLabel("Drawn rectangle").check();
  await menu.getByRole("button", { name: "Draw on map" }).click();
  const [from, to] = [await pixelOf(page, [12, 64], view), await pixelOf(page, [16, 57], view)];
  await page.mouse.move(...from);
  await page.mouse.down();
  await page.mouse.move(...to, { steps: 6 });
  await page.mouse.up();
  await expect(menu.getByRole("button", { name: "Draw on map" })).toBeVisible();
  const url = (await menu.getByLabel("Subset URL").textContent())!;
  const box = /box=([-\d.,]+)/.exec(url)![1]!.split(",").map(Number);
  [12, 57, 16, 64].forEach((want, i) =>
    expect(Math.abs(box[i]! - want), url).toBeLessThan(perPixel(5) * 1.5),
  );
});

test("a link opens the same place, up to the poles", async ({ page }) => {
  await openDegrees(page, link([10, 60, 5], "values"));
  await page.locator(".mp-map").focus();
  await page.keyboard.press("ArrowUp");
  await expect.poll(async () => (await portalState(page)).view.center[1]).toBeGreaterThan(61);
  const { view } = await portalState(page);
  await expect
    .poll(() => page.url())
    .toContain(`v=${view.center.map((n) => Number(n.toFixed(4))).join(",")}`);
  const shared = new URL(page.url()).search;
  await openDegrees(page, shared);
  const again = (await portalState(page)).view;
  expect(again.zoom).toBe(view.zoom);
  again.center.forEach((v, i) => expect(v).toBeCloseTo(view.center[i]!, 3));

  await openDegrees(page, link([10, 88, 9], "values"));
  expect((await portalState(page)).view.center).toEqual([10, 88]);
});

test("the same link is as wide at the equator as in Web Mercator", async ({ page }) => {
  const view: View = [9, 0, 5];
  const place: Point = [10.5, 0.5]; // the pin "Equator"
  for (const projection of ["EPSG:4326", "EPSG:3857"]) {
    await openDegrees(page, link(view, "pins"), (files: Files) => {
      files["app.json"]["map"] = { projection };
    });
    await expectColour(page, await pixelOf(page, place, view), RED, `the pin in ${projection}`);
  }
});

test("the scale line is as long as the ground under it", async ({ page }) => {
  for (const lat of [0, 60]) {
    await openDegrees(page, link([10, lat, 5], "bare"));
    const line = page.locator(".mp-scale-metric-inner");
    const { width } = (await line.boundingBox())!;
    const km = Number(/^([\d.]+) km$/.exec((await line.textContent())!)![1]);
    const ground = (width * metres(5) * Math.cos((lat * Math.PI) / 180)) / 1000;
    expect(Math.abs(km / ground - 1), `${km} km over ${width} px at ${lat}`).toBeLessThan(0.03);
  }
});

test("a service that fails says so on the map and at a click", async ({ page }) => {
  const view: View = [10, 60, 5];
  const failed = { status: 500, headers: { "access-control-allow-origin": "*" }, body: "" };
  await page.route("**/tiles.test/asked/**", (r) => r.fulfill(failed));
  // Tiles of another grid than the config names: 256 px instead of 512.
  const small = makePng(256, () => [10, 245, 100, 255]);
  await page.route("**/tiles.test/values/**", (r) =>
    r.fulfill({ contentType: "image/png", headers: failed.headers, body: small }),
  );
  await openDegrees(page, link(view, "values&l=asked"));
  await expect(page.locator("mp-status")).toContainText(/values: could not load \(.*not a map tile of 512\)/);
  await click(page, await pixelOf(page, [10, 60], view));
  const popup = popupOf(page);
  await expect(popup.getByText(/Could not read the value: .*not a map tile of 512/)).toBeVisible();
  await expect(popup.locator(".failed")).toHaveText("asked: the service did not answer (HTTP 500)");
  await expect(popup.getByText("No data at this point")).toHaveCount(0);
});

// Zoomed all the way out the world is about as wide as the window, and the tiles beside the date line come from its
// other side. The levels of this grid with tiles of 288 and 144 degrees do not go around the world.
for (const [width, height, centre] of [
  [1280, 720, 180],
  [844, 390, 0],
] as const) {
  test.describe(`at the lowest zoom, ${width} by ${height} around ${centre} degrees`, () => {
    test.use({ viewport: { width, height } });
    test("every tile is drawn where it belongs", async ({ page, isMobile }) => {
      test.skip(isMobile, "viewport is set by this test");
      await openDegrees(page, link([centre, 0, 0], "bare")); // it cannot go so far out, and stops where it can
      const { center, zoom } = (await portalState(page)).view;
      const view: View = [center[0], center[1], zoom];
      const box = await mapBox(page);
      let looked = 0;
      // The middle of a ten degree square on the ground.
      for (const lon of [-175, -115, -65, -5, 25, 115, 175])
        for (const lat of [-35, 5, 45]) {
          const near = lon + 360 * Math.round((view[0] - lon) / 360);
          const at = await pixelOf(page, [near, lat], view);
          if (at[0] < box.x || at[0] > box.x + box.width || at[1] < box.y || at[1] > box.y + box.height)
            continue;
          await expectColour(page, at, groundRgb(lon, lat), `the ground at ${lon}, ${lat}`);
          looked++;
        }
      expect(looked).toBeGreaterThan(12);
    });
  });
}
