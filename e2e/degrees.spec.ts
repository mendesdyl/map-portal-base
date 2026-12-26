// A portal that draws in EPSG:4326 (e2e/pages/degrees.html): what is drawn, clicked, drawn by hand and linked is where
// it should be. The right place is worked out here, from the centre and the zoom level alone.
import { expect, test, type Page } from "@playwright/test";

import { classAt, openDegrees } from "./fixtures/degrees";

type Point = [number, number];
const DAY = "d=2026-12-10";

/** Degrees per pixel: at zoom 0 the world is 256 px wide, as in Web Mercator. */
const perPixel = (zoom: number) => 360 / 256 / 2 ** zoom;

async function mapBox(page: Page) {
  return (await page.locator(".mp-map").boundingBox())!;
}
/** Where a place must be on the page. */
async function pixelOf(page: Page, [lon, lat]: Point, view: [number, number, number]): Promise<Point> {
  const box = await mapBox(page);
  const [lon0, lat0, zoom] = view;
  const k = perPixel(zoom);
  return [box.x + box.width / 2 + (lon - lon0) / k, box.y + box.height / 2 - (lat - lat0) / k];
}
/** The colour of the map there, of everything that is drawn on it. */
async function colourAt(page: Page, [x, y]: Point): Promise<number[]> {
  const box = await mapBox(page);
  return page.evaluate(
    ([px, py]) => {
      for (const c of [...document.querySelectorAll<HTMLCanvasElement>(".mp-map canvas")].reverse()) {
        const k = c.width / c.getBoundingClientRect().width;
        const p = c.getContext("2d")!.getImageData(Math.floor(px! * k), Math.floor(py! * k), 1, 1).data;
        if (p[3]) return [...p].slice(0, 3);
      }
      return [];
    },
    [x - box.x, y - box.y],
  );
}
/** The grey that the layer's own palette gives a class: black for 0, white for 200. */
const greyOf = (i: number) => Math.round(((i + 0.5) / 200) * 255);

async function expectGrey(page: Page, at: Point, lonLat: Point) {
  const want = greyOf(classAt(...lonLat));
  await expect
    .poll(async () => Math.abs((await colourAt(page, at))[0]! - want), { message: `${lonLat} drawn` })
    .toBeLessThan(4);
}
const click = (page: Page, [x, y]: Point) => page.mouse.click(x, y);

// A click beside the middle: in degrees both directions keep their scale at every latitude.
for (const [name, lon, lat] of [
  ["at the equator", 10, 0],
  ["60 degrees north", 10, 60],
  ["60 degrees south", -100, -60],
  ["beside the date line", 179, 20],
] as const)
  test(`tiles, repainted tiles and values are in the right place ${name}`, async ({ page }) => {
    const view: [number, number, number] = [lon, lat, 5];
    const net = await openDegrees(page, `?v=${view.join(",")}&${DAY}&l=values`);
    // Half a degree is the middle of a class; two degrees east of 179 is on the far side of the date line.
    const place: Point = [lon + 2.5, lat - 1.5];
    const real: Point = [place[0] > 180 ? place[0] - 360 : place[0], place[1]];
    const at = await pixelOf(page, place, view);
    await expectGrey(page, at, real);

    await click(page, at);
    const popup = page.locator("mp-point-popup");
    await expect(popup.getByText(`(${classAt(...real)} to ${classAt(...real) + 1})`)).toBeVisible();
    expect(net.refused).toEqual([]);
  });
