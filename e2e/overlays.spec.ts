import { expect, test, type Page } from "@playwright/test";
import { openApp, prepare } from "./helpers";

const CORS = { "access-control-allow-origin": "*" };
const KML = (n: number) =>
  `<kml xmlns="http://www.opengis.net/kml/2.2"><Document>${Array.from(
    { length: n },
    (_, i) =>
      `<Placemark><Polygon><outerBoundaryIs><LinearRing><coordinates>-70,${30 + i} -65,${30 + i} -65,${31 + i} -70,${30 + i}</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark>`,
  ).join("")}</Document></kml>`;

const features = (page: Page) =>
  page.evaluate(() => {
    const { map } = (window as unknown as { __mp: { map: { map: import("ol/Map").default } } }).__mp.map;
    let n = 0;
    map.getAllLayers().forEach((l) => {
      const s = (l as unknown as { getSource(): { getFeatures?(): unknown[] } }).getSource();
      n += s?.getFeatures?.().length ?? 0;
    });
    return n;
  });

async function mockOverlays(page: Page) {
  const urls: string[] = [];
  await page.route("**/sampleserver6.arcgisonline.com/tracks/**", (route) => {
    const url = route.request().url();
    urls.push(url);
    // 20261210 has one track, 20261209 has three, anything else is missing
    if (url.includes("20261210")) return route.fulfill({ body: KML(1), headers: CORS });
    if (url.includes("20261209")) return route.fulfill({ body: KML(3), headers: CORS });
    return route.fulfill({ status: 404, body: "", headers: CORS });
  });
  return urls;
}

test.describe("dated KML overlays", () => {
  test("load for the selected date and reload on date change", async ({ page }) => {
    const urls = await mockOverlays(page);
    await openApp(page, "?v=-68,32,4&d=2026-12-10&l=tracks");
    await expect.poll(() => features(page)).toBe(1);
    expect(urls.at(-1)).toContain("tracks/20261210.kml");

    await page.getByRole("button", { name: "Previous date" }).click();
    await expect.poll(() => features(page)).toBe(3);
    expect(urls.at(-1)).toContain("tracks/20261209.kml");

    await page.getByRole("button", { name: "Previous date" }).click();
    await expect.poll(() => features(page)).toBe(0);
    await expect(page.locator("mp-nodata-notice")).toContainText("has no data for 8 Dec 2026.");
  });
});

test.describe("reference layers", () => {
  test("a dynamic ArcGIS map layer requests export images", async ({ page }) => {
    const urls = await prepare(page);
    await openApp(page, "?v=-68,32,3&d=2026-12-10&l=time-zones");
    const own = () => urls.filter((u) => u.includes("/WorldTimeZones/MapServer/export"));
    await expect.poll(() => own().length).toBeGreaterThan(0);
    const q = new URL(own()[0]!).searchParams;
    expect(q.get("f")).toBe("image");
    expect(q.get("TRANSPARENT")).toBe("true");
    expect(q.get("LAYERS")).toBe("show:1");
    await expect(page.locator("body")).not.toContainText("no renderer");
  });

  test("an ArcGIS image layer requests its tiles from the image service", async ({ page }) => {
    const urls = await prepare(page);
    await openApp(page, "?v=-98,40,4&d=2026-12-10&l=land-cover");
    const own = () => urls.filter((u) => u.includes("/NLCDLandCover2001/ImageServer/exportImage"));
    await expect.poll(() => own().length).toBeGreaterThan(0);
    const q = new URL(own()[0]!).searchParams;
    expect(q.get("f")).toBe("image");
    expect(q.get("time")).toBeNull(); // it has no dates
    await expect(page.locator("mp-nodata-notice .notice")).toHaveCount(0);
  });

  test("an ArcGIS feature layer loads the features in view", async ({ page }) => {
    const urls = await prepare(page);
    await openApp(page, "?v=-68,32,4&d=2026-12-10&l=earthquakes");
    await expect.poll(() => features(page)).toBeGreaterThan(0);
    const query = urls.find((u) => u.includes("/USGS_Seismic_Data_v1/FeatureServer/0/query"))!;
    expect(new URL(query).searchParams.get("outSR")).toBe("3857");
  });

  test("a static KMZ reference layer loads once and ignores the date", async ({ page }) => {
    const urls = await prepare(page);
    await openApp(page, "?v=-68,32,4&d=2026-12-10&l=cities");
    await expect.poll(() => features(page)).toBe(2);
    await page.getByRole("button", { name: "Previous date" }).click();
    await page.waitForTimeout(300);
    expect(urls.filter((u) => u.includes("/SampleWorldCities/"))).toHaveLength(1);
  });
});

test.describe("snapshot-backed layers", () => {
  test("say 'unavailable' in the status bar when a linked layer's snapshot is missing", async ({ page }) => {
    await page.route("**/snapshots/**", (route) => route.fulfill({ status: 404, body: "" }));
    await openApp(page, "?v=-68,32,4&d=2026-12-10&l=antennas");
    await expect(page.getByRole("status")).toContainText("unavailable");
    expect(await features(page)).toBe(0);
  });

  test("are disabled in the layer list, with the reason", async ({ page }) => {
    // Availability comes from snapshots/index.json: an index that lists no snapshot file.
    await page.route("**/snapshots/**", (route) => route.fulfill({ status: 404, body: "" }));
    await page.route("**/snapshots/index.json", (route) =>
      route.fulfill({ json: { generated: "2026-12-10T00:00:00Z", files: {} } }),
    );
    await openApp(page, "?v=-68,32,4&d=2026-12-10&l=level");
    const rail = page.getByRole("button", { name: "Layers", exact: true });
    if ((await rail.getAttribute("aria-expanded")) !== "true") await rail.click();
    const panel = page.locator("mp-layers-panel");
    await panel.getByRole("searchbox").fill("antennas");
    const box = panel.getByRole("button", { name: /^Show Deep Space Network antennas on map$/ });
    await expect(box).toBeDisabled();
    await expect(panel.getByText("unavailable")).toBeVisible();
  });

  test("render when the snapshot exists", async ({ page }) => {
    await page.route("**/snapshots/antennas.geojson", (route) =>
      route.fulfill({
        body: JSON.stringify({
          type: "FeatureCollection",
          features: [
            {
              type: "Feature",
              properties: { name: "Test station" },
              geometry: { type: "Point", coordinates: [-70, 32] },
            },
          ],
        }),
        contentType: "application/geo+json",
      }),
    );
    await openApp(page, "?v=-68,32,4&d=2026-12-10&l=antennas");
    await expect.poll(() => features(page)).toBe(1);
  });
});
