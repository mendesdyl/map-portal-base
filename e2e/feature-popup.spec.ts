import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { editConfig, editLayer, mockCoverage, openApp, prepare } from "./helpers";

// Feature sections of the point popup: a KML placemark with a hostile description, an ArcGIS point layer asked
// for its features at the click, and a layer with values in the same box.
const QUERY = "**/WorldTimeZones/MapServer/0/query**";
const VIEW = "?v=-70,38,5&d=2026-12-10";

const kml = `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2"><Document>
<Style id="s"><PolyStyle><color>800000ff</color><fill>1</fill></PolyStyle></Style>
<Placemark id="p1"><name>Alpha</name><styleUrl>#s</styleUrl><description><![CDATA[<html><head><meta http-equiv="x"></head><body onload="window.__pwned=1">
<table style="width:1px"><tr><td>Name</td><td>Safe <b>bold</b></td></tr></table>
<script>window.__pwned = 1</script>
<img src="https://img.test/thumb.png" onerror="window.__pwned=1" width="900">
<img src="https://img.test/plus_dl.png" alt="Add to cart">
<a href="javascript:window.__pwned=1">js link</a>
<a href="http://docs.test/file.docx" onclick="window.__pwned=1" target="_self">doc link</a>
<svg><script>window.__pwned=1</script></svg><iframe src="https://evil.test"></iframe>
</body></html>]]></description>
<Polygon><outerBoundaryIs><LinearRing><coordinates>-80,30,0 -60,30,0 -60,45,0 -80,45,0 -80,30,0</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark>
</Document></kml>`;

async function stubKml(page: Page) {
  await page.route("**/tracks/*.kml", (r) =>
    r.fulfill({
      status: 200,
      contentType: "application/vnd.google-earth.kml+xml",
      headers: { "access-control-allow-origin": "*" },
      body: kml,
    }),
  );
  await page.route("**/img.test/**", (r) => r.fulfill({ status: 404, body: "" }));
}

const GAUGE = {
  features: [
    {
      attributes: {
        OBJECTID: 7,
        site_no: "05078520",
        site_name: "CYR CREEK NEAR MARCOUX CORNERS, MN",
        da_sqkm: 1234.5,
      },
      geometry: { x: -70, y: 38 },
    },
  ],
};

/** The demo's map service layer as a gauge network: asked for its features at a click, with a live reading. */
async function stubGauges(page: Page, features = GAUGE.features) {
  const cors = { "access-control-allow-origin": "*" };
  await prepare(page);
  await editLayer(page, "reference", "time-zones", (layer) => {
    layer.popup = {
      title: ["{site_name}"],
      fields: [
        { field: "site_no", label: "Site" },
        { field: "da_sqkm", label: "Drainage area", units: "km²", format: "number" },
      ],
      links: [{ href: "https://gauges.test/{site_no}/", label: "Site page" }],
      query: { layer: 0 },
      live: { url: "https://readings.test/iv/?sites={site_no}", parser: "usgs-iv" },
    };
  });
  await page.route(QUERY, (r) =>
    r.fulfill({
      status: 200,
      contentType: "application/json",
      headers: cors,
      body: JSON.stringify({ features }),
    }),
  );
  await page.route("**/readings.test/iv/**", (r) => {
    const t = new Date(Date.now() - 3_600_000).toISOString();
    const series = (code: string, name: string, unit: string, v: string) => ({
      variable: {
        variableCode: [{ value: code }],
        variableName: name,
        unit: { unitCode: unit },
        noDataValue: -999999,
      },
      values: [{ value: [{ value: v, dateTime: t }] }],
    });
    return r.fulfill({
      status: 200,
      contentType: "application/json",
      headers: cors,
      body: JSON.stringify({
        value: { timeSeries: [series("00060", "Streamflow, ft&#179;/s", "ft3/s", "1230.00")] },
      }),
    });
  });
}

async function clickMapCentre(page: Page) {
  const box = (await page.locator("#map").boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
}

const highlights = (page: Page) =>
  page.evaluate(() => {
    const map = (window as unknown as { __mp: { map: { map: import("ol/Map").default } } }).__mp.map.map;
    const layer = map
      .getLayers()
      .getArray()
      .find((l) => l.get("role") === "point-highlight") as import("ol/layer/Vector").default;
    return layer.getSource()!.getFeatures().length;
  });

const popupOf = (page: Page) => page.getByRole("dialog", { name: /Details at/ });

async function axe(page: Page) {
  const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  return r.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
}

test.describe("feature popups", () => {
  test("a KML placemark shows its sanitised description; nothing in it runs", async ({ page }) => {
    await stubKml(page);
    await openApp(page, `${VIEW}&l=tracks`);
    await clickMapCentre(page);
    const popup = popupOf(page);
    await expect(popup).toBeVisible();
    await expect(popup.locator("li[data-kind=feature]")).toHaveCount(1);
    await expect(popup).toContainText("Track Alpha");
    const desc = popup.locator(".desc");
    await expect(desc).toContainText("Safe bold");
    await expect(desc.locator("b")).toHaveText("bold");
    for (const bad of ["script", "svg", "iframe", "[onclick]", "[onerror]", "[onload]", "[style]"])
      await expect(desc.locator(bad)).toHaveCount(0);
    // javascript: has no href; the http link is https, new tab, no opener; Add-to-cart image is gone.
    await expect(desc.locator("a:not([href])")).toHaveCount(1);
    const doc = desc.locator("a[href]");
    await expect(doc).toHaveAttribute("href", "https://docs.test/file.docx");
    await expect(doc).toHaveAttribute("target", "_blank");
    await expect(doc).toHaveAttribute("rel", "noopener noreferrer");
    await expect(desc.locator("img[src*=plus_dl]")).toHaveCount(0);
    // The thumbnail 404s and is hidden rather than shown broken.
    const img = desc.locator("img");
    await expect(img).toHaveAttribute("loading", "lazy");
    await expect(img).toHaveAttribute("referrerpolicy", "no-referrer");
    await expect(img).toBeHidden();
    expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined();
    expect(await axe(page)).toEqual([]);
    await page.keyboard.press("Escape");
    await expect(popup).toHaveCount(0);
  });

  test("the sanitiser is not loaded until a description needs it", async ({ page }) => {
    const files: string[] = [];
    page.on("request", (r) => files.push(r.url()));
    await stubKml(page);
    await openApp(page, `${VIEW}&l=tracks`);
    expect(files.some((u) => /purify/i.test(u))).toBe(false);
    await clickMapCentre(page);
    await expect(popupOf(page).locator(".desc")).toBeVisible();
    expect(files.some((u) => /purify/i.test(u))).toBe(true);
  });

  test("a gauge layer is asked for its features: fields, live reading and a site link", async ({ page }) => {
    await stubGauges(page);
    await openApp(page, `${VIEW}&l=time-zones`);
    await clickMapCentre(page);
    const popup = popupOf(page);
    await expect(popup).toContainText("CYR CREEK NEAR MARCOUX CORNERS, MN");
    await expect(popup).toContainText("05078520");
    await expect(popup).toContainText("1,234.5");
    await expect(popup.locator(".live")).toContainText(/Latest: 1,230 ft³\/s · \w{3} \d+, \d\d:\d\d UTC/);
    const link = popup.getByRole("link", { name: /^Site page/ });
    await expect(link).toHaveAttribute("href", "https://gauges.test/05078520/");
    await expect(link).toHaveAttribute("rel", "noopener noreferrer");
    expect(await axe(page)).toEqual([]);
  });

  test("a failed live reading says so; a click with no gauge nearby opens nothing", async ({ page }) => {
    await stubGauges(page);
    await page.unroute("**/readings.test/iv/**");
    await page.route("**/readings.test/iv/**", (r) =>
      r.fulfill({ status: 503, headers: { "access-control-allow-origin": "*" }, body: "" }),
    );
    await openApp(page, `${VIEW}&l=time-zones`);
    await clickMapCentre(page);
    const popup = popupOf(page);
    await expect(popup).toContainText("CYR CREEK");
    await expect(popup.locator(".live")).toHaveText("Latest reading: the service did not answer (HTTP 503)");
    expect(await axe(page)).toEqual([]);
    await page.keyboard.press("Escape");

    await page.unroute(QUERY);
    await page.route(QUERY, (r) =>
      r.fulfill({
        status: 200,
        contentType: "application/json",
        headers: { "access-control-allow-origin": "*" },
        body: '{"features":[]}',
      }),
    );
    await clickMapCentre(page);
    await page.waitForTimeout(600);
    await expect(popup).toHaveCount(0);
  });

  test("a service that does not answer is named, and hides nothing that others found", async ({ page }) => {
    await stubGauges(page);
    await stubKml(page);
    await page.unroute(QUERY);
    await page.route(QUERY, (r) =>
      r.fulfill({ status: 503, headers: { "access-control-allow-origin": "*" }, body: "" }),
    );
    await openApp(page, `${VIEW}&l=tracks&l=time-zones`);
    await clickMapCentre(page);
    const popup = popupOf(page);
    await expect(popup).toContainText("Alpha");
    await expect(popup.locator(".failed")).toHaveText("Time zones: the service did not answer (HTTP 503)");
    expect(await axe(page)).toEqual([]);
    await page.keyboard.press("Escape");
    // Alone on the map it still says so: an empty click would read as "nothing here".
    await openApp(page, `${VIEW}&l=time-zones`);
    await clickMapCentre(page);
    await expect(popup.locator(".failed")).toHaveText("Time zones: the service did not answer (HTTP 503)");
  });

  test("a layer that could not load its features, or not yet, never reads as nothing here", async ({
    page,
  }) => {
    const QUAKES = "**/USGS_Seismic_Data_v1/FeatureServer/0/query**";
    await prepare(page);
    await page.route(QUAKES, (r) =>
      r.fulfill({ status: 500, headers: { "access-control-allow-origin": "*" }, body: "" }),
    );
    await mockCoverage(page.context());
    /** Until the page says how the layer is doing: `openApp` would wait for all to arrive. */
    const open = async () => {
      await page.goto("/?v=-68,23,3&l=time-zones&l=earthquakes");
      await expect(page.locator("mp-status")).toContainText("Earthquakes");
    };
    await open();
    await clickMapCentre(page);
    const popup = popupOf(page);
    await expect(popup).toContainText("Time zones");
    await expect(popup.locator(".failed")).toHaveText("Earthquakes: the service did not answer (HTTP 500)");
    await expect(popup).not.toContainText("Nothing here");
    expect(await axe(page)).toEqual([]);

    await page.unroute(QUAKES);
    let release!: () => void;
    const released = new Promise<void>((r) => (release = r));
    await page.route(QUAKES, async (r) => {
      await released;
      await r.fallback();
    });
    await open();
    await clickMapCentre(page);
    await expect(popup).toContainText("Checking Earthquakes…");
    await expect(popup).not.toContainText("Nothing here");
    release();
    // Its feature comes as one more page, before the one on show: the earthquakes lie on top.
    await expect(popup.getByText("2 of 2")).toBeVisible();
    await expect(popup).not.toContainText("Checking");
    await popup.getByRole("button", { name: "Previous item" }).click();
    await expect(popup).toContainText("M 5.4");
  });

  test("a service that takes too long is said to be checked, then to have failed", async ({ page }) => {
    await stubGauges(page);
    await editConfig<{ ui: Record<string, unknown>; fallback: { timeoutMs: number } }>(
      page,
      "app.json",
      (doc) => {
        doc.ui["featurePopup"] = { width: 420, queryWaitMs: 500 };
        doc.fallback.timeoutMs = 3000;
      },
    );
    await page.unroute(QUERY);
    await page.route(QUERY, () => {}); // never answered
    await openApp(page, `${VIEW}&l=time-zones`);
    await clickMapCentre(page);
    const popup = popupOf(page);
    await expect(popup).toContainText("Checking Time zones…");
    await expect(popup.locator(".failed")).toHaveText(
      "Time zones: the service did not answer (nothing within 3 s)",
    );
    await expect(popup).not.toContainText("Checking");
  });

  test("a layer with values alone is a single page with no stepper", async ({ page }) => {
    await openApp(page, `${VIEW}&l=sst-mur`);
    await clickMapCentre(page);
    const popup = popupOf(page);
    await expect(popup.locator("li")).toHaveCount(1);
    await expect(popup.getByRole("button", { name: "Next item" })).toHaveCount(0);
  });

  test("overlapping items are stepped through one page at a time", async ({ page }) => {
    await page.route("**/tracks/*.kml", (r) =>
      r.fulfill({
        status: 200,
        contentType: "application/vnd.google-earth.kml+xml",
        headers: { "access-control-allow-origin": "*" },
        body: twoPlacemarks,
      }),
    );
    await openApp(page, `${VIEW}&l=sst-mur&l=tracks`);
    await clickMapCentre(page);
    const popup = popupOf(page);
    const count = popup.getByText(/^\d+ of \d+$/);
    const next = popup.getByRole("button", { name: "Next item" });
    const prev = popup.getByRole("button", { name: "Previous item" });
    await expect(count).toHaveText("1 of 3");
    await expect(count).toHaveAttribute("aria-live", "polite");
    await expect(popup).toContainText("Track Beta"); // the later (top) feature first
    await expect(prev).toHaveAttribute("aria-disabled", "true");
    // The page's feature is outlined on the map.
    expect(await highlights(page)).toBe(1);

    await next.click();
    await expect(count).toHaveText("2 of 3");
    await expect(popup).toContainText("Track Alpha");
    await expect(next).toBeFocused();
    await page.keyboard.press("ArrowRight");
    await expect(count).toHaveText("3 of 3");
    // The Values page: the layer's value, and no outline on the map.
    await expect(popup.locator(".value")).toContainText(/\d/);
    await expect(popup).toContainText("SST 1 km");
    await expect(next).toHaveAttribute("aria-disabled", "true");
    await expect(next).toBeFocused();
    expect(await highlights(page)).toBe(0);
    await next.click({ force: true }); // aria-disabled: a click at the end does nothing
    await expect(count).toHaveText("3 of 3");
    await page.keyboard.press("ArrowLeft");
    await expect(count).toHaveText("2 of 3");
    await prev.click();
    await expect(count).toHaveText("1 of 3");
    expect(await highlights(page)).toBe(1);
    expect(await axe(page)).toEqual([]);
    await page.keyboard.press("Escape");
    await expect(popup).toHaveCount(0);
    expect(await highlights(page)).toBe(0);
  });

  test("the stepper fits the header on a 320px screen", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await page.route("**/tracks/*.kml", (r) =>
      r.fulfill({
        status: 200,
        contentType: "application/vnd.google-earth.kml+xml",
        headers: { "access-control-allow-origin": "*" },
        body: twoPlacemarks,
      }),
    );
    await openApp(page, `${VIEW}&l=tracks`);
    await clickMapCentre(page);
    const popup = popupOf(page);
    await expect(popup.getByText("1 of 2")).toBeVisible();
    const h = await popup.locator("header").boundingBox();
    const close = await popup.getByRole("button", { name: "Close point values" }).boundingBox();
    const next = await popup.getByRole("button", { name: "Next item" }).boundingBox();
    expect(h!.height).toBeLessThan(48);
    expect(close!.x + close!.width).toBeLessThanOrEqual(320);
    expect(next!.x + next!.width).toBeLessThanOrEqual(close!.x);
  });

  test("a late query result adds a page without moving the current one", async ({ page }) => {
    await stubKml(page);
    await stubGauges(page);
    await page.route(QUERY, async (r) => {
      await new Promise((res) => setTimeout(res, 1200));
      await r.fulfill({
        status: 200,
        contentType: "application/json",
        headers: { "access-control-allow-origin": "*" },
        body: JSON.stringify(GAUGE),
      });
    });
    await openApp(page, `${VIEW}&l=tracks&l=time-zones`);
    await clickMapCentre(page);
    const popup = popupOf(page);
    await expect(popup).toContainText("Track Alpha");
    await expect(popup.getByText(/Checking /)).toBeVisible();
    await expect(popup.getByRole("button", { name: "Next item" })).toHaveCount(0);
    await expect(popup.getByText(/^\d+ of \d+$/)).toHaveText("2 of 2", { timeout: 6000 });
    // The gauge layer is on top, so its page sits before the one on show; the user stays on Alpha.
    await expect(popup).toContainText("Track Alpha");
    await expect(popup.getByText(/Checking /)).toHaveCount(0);
    await expect(popup.getByText(/Nothing here/)).toHaveCount(0);
    await popup.getByRole("button", { name: "Previous item" }).click();
    await expect(popup).toContainText("CYR CREEK");
    // The gauge came from the service query, not the map: its point is outlined all the same.
    expect(await highlights(page)).toBe(1);
  });
});

const twoPlacemarks = `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2"><Document>
<Placemark id="p1"><name>Alpha</name><Polygon><outerBoundaryIs><LinearRing><coordinates>-80,30,0 -60,30,0 -60,45,0 -80,45,0 -80,30,0</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark>
<Placemark id="p2"><name>Beta</name><Polygon><outerBoundaryIs><LinearRing><coordinates>-75,32,0 -65,32,0 -65,44,0 -75,44,0 -75,32,0</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark>
</Document></kml>`;
