import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { openApp } from "./helpers";
import { makePng } from "./png";

const fixture = (name: string) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8");
const tile = makePng(256, (x) => [200, x % 256, 40, 255]);
// View centred on (-68, 38): the first feature of every fixture sits in the middle of the map.
const QUERY = "?v=-68,38,5&d=2026-12-10";

async function openPanel(page: Page) {
  const btn = page.getByRole("button", { name: "My data", exact: true });
  if ((await btn.getAttribute("aria-expanded")) !== "true") await btn.click();
  return page.locator("mp-userdata-panel");
}
/** Phones close the drawer while drawing and reopen it afterwards: wait for that before touching it. */
async function drawerBack(page: Page, isMobile: boolean) {
  if (isMobile)
    await expect(page.getByRole("button", { name: "My data", exact: true })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
}
async function closePanel(page: Page) {
  const btn = page.getByRole("button", { name: "My data", exact: true });
  if ((await btn.getAttribute("aria-expanded")) === "true") await btn.click();
}

/** Features in every user-data OL layer, by layer id. */
async function userFeatures(page: Page): Promise<Record<string, number>> {
  return page.evaluate(() => {
    const { map } = (window as unknown as { __mp: { map: { map: import("ol/Map").default } } }).__mp.map;
    const out: Record<string, number> = {};
    for (const l of map.getLayers().getArray()) {
      if (l.get("role") !== "user-data") continue;
      const src = (l as import("ol/layer/Vector").default).getSource();
      if (src && "getFeatures" in src) out[String(l.get("userLayerId"))] = src.getFeatures().length;
    }
    return out;
  });
}
const total = async (page: Page) => Object.values(await userFeatures(page)).reduce((a, b) => a + b, 0);

/** Click the map where lon/lat is. */
async function clickMapAt(page: Page, lon: number, lat: number, opts: { dbl?: boolean } = {}) {
  // Adding a layer zooms to it (animated): wait for the view to settle before aiming.
  await page.waitForFunction(
    () =>
      !(window as unknown as { __mp: { map: { map: import("ol/Map").default } } }).__mp.map.map
        .getView()
        .getAnimating(),
  );
  const pt = await page.evaluate(
    ([lo, la]) => {
      const { map } = (window as unknown as { __mp: { map: { map: import("ol/Map").default } } }).__mp.map;
      const R = 20037508.342789244;
      const x = ((lo as number) * R) / 180;
      const y = (Math.log(Math.tan(((90 + (la as number)) * Math.PI) / 360)) * R) / Math.PI;
      // Bring the target to the middle of the map, clear of the date bar and the drawer.
      map.getView().setCenter([x, y]);
      map.renderSync();
      const px = map.getPixelFromCoordinate([x, y]) as number[];
      const r = (map.getTargetElement() as HTMLElement).getBoundingClientRect();
      return [r.left + (px[0] ?? 0), r.top + (px[1] ?? 0)] as [number, number];
    },
    [lon, lat],
  );
  if (opts.dbl) await page.mouse.dblclick(pt[0], pt[1]);
  else await page.mouse.click(pt[0], pt[1]);
}

/** Drop a file on the map (the same events a real drag from the desktop sends). */
async function dropOnMap(page: Page, name: string, text: string, type = "text/plain") {
  await page.evaluate(
    ([n, t, ty]) => {
      const dt = new DataTransfer();
      dt.items.add(new File([t as string], n as string, { type: ty as string }));
      const map = document.getElementById("map") as HTMLElement;
      map.dispatchEvent(new DragEvent("dragover", { dataTransfer: dt, bubbles: true, cancelable: true }));
      map.dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true }));
    },
    [name, text, type],
  );
}

const files = (name: string, mimeType: string, body: string) => ({
  name,
  mimeType,
  buffer: Buffer.from(body),
});

test.describe("My data", () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      if (!sessionStorage.getItem("ud-clean")) {
        localStorage.removeItem("mp.userdata.v1");
        sessionStorage.setItem("ud-clean", "1");
      }
    });
  });

  test("zoom-to-fit keeps both points clear of the drawer, date bar and legend", async ({
    page,
    isMobile,
  }) => {
    await openApp(page, QUERY);
    const panel = await openPanel(page);
    const csv = "Name,Latitude,Longitude\nWest,27.5,-82\nEast,45,-58\n";
    await panel.locator("#ud-file").setInputFiles(files("far.csv", "text/csv", csv));
    await expect.poll(() => total(page)).toBe(2);
    await page.waitForFunction(
      () =>
        !(window as unknown as { __mp: { map: { map: import("ol/Map").default } } }).__mp.map.map
          .getView()
          .getAnimating(),
    );
    // On a phone the drawer is a full-screen sheet: look at the map once it is closed.
    if (isMobile) await closePanel(page);
    const res = await page.evaluate(() => {
      const { map } = (window as unknown as { __mp: { map: { map: import("ol/Map").default } } }).__mp.map;
      map.renderSync();
      const mr = (map.getTargetElement() as HTMLElement).getBoundingClientRect();
      const root = document.querySelector("mp-app")?.shadowRoot as ShadowRoot;
      const covers = [".drawer-pos", "mp-datebar", "mp-legend", "mp-readout"]
        .map((q) => root.querySelector(q) as HTMLElement | null)
        .filter((e): e is HTMLElement => !!e && !e.hidden)
        .map((e) => ({ name: e.className || e.tagName, r: e.getBoundingClientRect() }))
        .filter((c) => c.r.width > 0 && c.r.height > 0);
      const R = 20037508.342789244;
      const px = (lo: number, la: number) => {
        const x = (lo * R) / 180;
        const y = (Math.log(Math.tan(((90 + la) * Math.PI) / 360)) * R) / Math.PI;
        const p = map.getPixelFromCoordinate([x, y]) as number[];
        return { x: mr.left + (p[0] ?? 0), y: mr.top + (p[1] ?? 0) };
      };
      return {
        map: { l: mr.left, t: mr.top, r: mr.right, b: mr.bottom },
        covers: covers.map((c) => ({ n: c.name, l: c.r.left, t: c.r.top, r: c.r.right, b: c.r.bottom })),
        pts: [px(-82, 27.5), px(-58, 45)],
      };
    });
    expect(res.covers.length).toBeGreaterThan(0);
    for (const p of res.pts) {
      expect(p.x, "inside the map").toBeGreaterThan(res.map.l);
      expect(p.x).toBeLessThan(res.map.r);
      expect(p.y).toBeGreaterThan(res.map.t);
      expect(p.y).toBeLessThan(res.map.b);
      for (const c of res.covers) {
        const under = p.x >= c.l && p.x <= c.r && p.y >= c.t && p.y <= c.b;
        expect(under, `point (${p.x}, ${p.y}) is under ${c.n}`).toBe(false);
      }
    }
  });

  test("the panel says plainly that data stays in the browser", async ({ page }) => {
    await openApp(page, QUERY);
    const panel = await openPanel(page);
    await expect(panel).toContainText("Your data stays in this browser");
    await expect(panel).toContainText("never uploaded");
  });

  test("a CSV from the file picker becomes points with a popup listing every field", async ({ page }) => {
    await openApp(page, QUERY);
    const panel = await openPanel(page);
    await panel.locator("#ud-file").setInputFiles(files("buoys.csv", "text/csv", fixture("buoys.csv")));
    await expect(panel.locator("[data-role=result]")).toContainText("Added buoys");
    await expect(panel.locator("[data-role=result]")).toContainText("2 features, 1 row skipped");
    await expect.poll(() => total(page)).toBe(2);
    // The layer is titled with the file name, in the panel and in Active layers.
    await expect(panel.locator("[data-user-layer]")).toContainText("buoys");
    await closePanel(page);
    await page.getByRole("button", { name: /^Active layers/ }).click();
    await expect(page.locator("mp-userdata-active")).toContainText("buoys");
    await page.getByRole("button", { name: /^Active layers/ }).click();

    await clickMapAt(page, -68, 38);
    const popup = page.getByRole("dialog", { name: "My data" });
    await expect(popup).toBeVisible();
    for (const t of ["Name", "Buoy A", "Depth", "100"]) await expect(popup).toContainText(t);
    // http(s) values are links, other text is not.
    const link = popup.getByRole("link", { name: "https://example.org/buoy-a" });
    await expect(link).toHaveAttribute("href", "https://example.org/buoy-a");
    await expect(link).toHaveAttribute("rel", /noopener/);
    // The point-value popup does not also open for this click.
    await expect(page.getByRole("dialog", { name: /Details at/ })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(popup).toHaveCount(0);
    // Clicking empty water falls through to the point-value popup rules (none here: no gridded layer).
    await clickMapAt(page, -75, 30);
    await expect(popup).toHaveCount(0);
  });

  test("dropping a file on the map adds it, and the legend and credits name it", async ({ page }) => {
    await openApp(page, QUERY);
    await dropOnMap(page, "lakes.geojson", fixture("lakes.geojson"));
    await expect.poll(() => total(page)).toBe(2);
    // Phones start with the legend collapsed.
    const toggle = page.getByRole("button", { name: /^Legend/ });
    if ((await toggle.getAttribute("aria-expanded")) === "false") await toggle.click();
    await expect(page.locator("mp-legend")).toContainText("lakes");
    await expect(page.locator("mp-attribution")).toContainText("My data: lakes");
    await clickMapAt(page, -68, 38);
    const popup = page.getByRole("dialog", { name: "My data" });
    await expect(popup).toContainText("Lake One");
    await expect(popup.getByRole("link", { name: "https://example.org/lake-one" })).toBeVisible();
  });

  test("KML is read and a bad file gives a clear message, not a crash", async ({ page }) => {
    await openApp(page, QUERY);
    const panel = await openPanel(page);
    const input = panel.locator("#ud-file");
    await input.setInputFiles(
      files("place.kml", "application/vnd.google-earth.kml+xml", fixture("place.kml")),
    );
    await expect(panel.locator("[data-role=result]")).toContainText("Added place");
    await expect.poll(() => total(page)).toBe(1);

    await input.setInputFiles(files("notes.txt", "text/plain", "just words"));
    await expect(panel.getByRole("alert")).toContainText("not a supported file");
    await input.setInputFiles(files("nocoords.csv", "text/csv", "a,b\n1,2\n"));
    await expect(panel.getByRole("alert")).toContainText("latitude/longitude");
    await input.setInputFiles(files("broken.geojson", "application/json", "{nope"));
    await expect(panel.getByRole("alert")).toContainText("not valid JSON");
    await input.setInputFiles(files("broken.kml", "text/plain", "<kml><oops"));
    await expect(panel.getByRole("alert")).toBeVisible();
    expect(await total(page)).toBe(1);
  });

  test("an ArcGIS FeatureServer layer is queried as GeoJSON", async ({ page }) => {
    const queries: string[] = [];
    await page.route("**/FeatureServer/0/query**", (route) => {
      queries.push(route.request().url());
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        headers: { "access-control-allow-origin": "*" },
        body: fixture("lakes.geojson"),
      });
    });
    await openApp(page, QUERY);
    const panel = await openPanel(page);
    await panel
      .getByLabel("Web address of a file or ArcGIS service")
      .fill("https://services1.arcgis.com/x/arcgis/rest/services/Lakes/FeatureServer/0");
    await panel.getByRole("button", { name: "Add", exact: true }).click();
    await expect(panel.locator("[data-role=result]")).toContainText("Lakes");
    await expect.poll(() => total(page)).toBeGreaterThan(0);
    const q = new URL(queries[0] ?? "http://none/");
    expect(q.searchParams.get("f")).toBe("geojson");
    expect(q.searchParams.get("outSR")).toBe("4326");
  });

  test("an ArcGIS MapServer URL becomes a tiled layer limited to the named sublayer", async ({ page }) => {
    const urls: string[] = [];
    await page.route("**/MapServer/export**", (route) => {
      urls.push(route.request().url());
      return route.fulfill({ status: 200, contentType: "image/png", body: tile });
    });
    await openApp(page, QUERY);
    const panel = await openPanel(page);
    await panel
      .getByLabel("Web address of a file or ArcGIS service")
      .fill("https://gis.example.org/arcgis/rest/services/Water/MapServer/3");
    await panel.getByRole("button", { name: "Add", exact: true }).click();
    await expect(panel.locator("[data-role=result]")).toContainText("Water");
    await expect.poll(() => urls.length).toBeGreaterThan(0);
    const u = new URL(urls[0] ?? "http://none/");
    expect(u.searchParams.get("LAYERS")).toBe("show:3");
    // A host that is not marked CORS-enabled in app.json must not get crossOrigin (rule 2): the tile loads.
    expect(await total(page)).toBe(0);
  });

  test("a link the browser cannot read cross-origin is explained", async ({ page }) => {
    await page.route("https://nocors.example.org/**", (route) => route.abort());
    await openApp(page, QUERY);
    const panel = await openPanel(page);
    await panel
      .getByLabel("Web address of a file or ArcGIS service")
      .fill("https://nocors.example.org/data.csv");
    await panel.getByRole("button", { name: "Add", exact: true }).click();
    await expect(panel.getByRole("alert")).toContainText("does not let this site read it");
    await expect(panel.getByRole("alert")).toContainText("Download the file");
    await panel.getByLabel("Web address of a file or ArcGIS service").fill("not a url");
    await panel.getByRole("button", { name: "Add", exact: true }).click();
    await expect(panel.getByRole("alert")).toContainText("http");
  });

  test("draw a point and a line, remove one item, export, and clear", async ({ page, isMobile }) => {
    await openApp(page, QUERY);
    let panel = await openPanel(page);
    await panel.getByRole("radio", { name: "Star" }).check({ force: true });
    await panel.getByRole("radio", { name: "Red" }).check({ force: true });
    await panel.getByLabel("Icon size").fill("40");
    await panel.getByRole("button", { name: "Place points" }).click();
    await clickMapAt(page, -68, 38);
    // Phones place one item and bring the drawer back; wide screens keep the tool on until stopped.
    await drawerBack(page, isMobile);
    panel = await openPanel(page);
    if ((await panel.getByRole("button", { name: "Stop placing points" }).count()) > 0)
      await panel.getByRole("button", { name: "Stop placing points" }).click();
    await expect(panel.locator(".items")).toContainText("Point 1");

    await panel.getByRole("button", { name: "Draw a line" }).click();
    await clickMapAt(page, -70, 36);
    await clickMapAt(page, -66, 40, { dbl: true });
    await drawerBack(page, isMobile);
    panel = await openPanel(page);
    await expect(panel.locator(".items")).toContainText("Line 1");
    await expect.poll(() => total(page)).toBe(2);

    // The keyboard path: a point at the map centre.
    await panel.getByRole("button", { name: "Add point at map centre" }).click();
    await expect(panel.locator(".items")).toContainText("Point 2");

    // Export GeoJSON and KML.
    const dl1 = page.waitForEvent("download");
    await panel.getByRole("button", { name: "Export GeoJSON" }).click();
    const gj = await dl1;
    expect(gj.suggestedFilename()).toMatch(/^map-portal-my-data-\d{8}\.geojson$/);
    const doc = JSON.parse(readFileSync((await gj.path()) as string, "utf8"));
    expect(doc.features.map((f: { geometry: { type: string } }) => f.geometry.type).sort()).toEqual([
      "LineString",
      "Point",
      "Point",
    ]);
    const star = doc.features.find((f: { properties: { name: string } }) => f.properties.name === "Point 1");
    expect(star.properties).toMatchObject({ icon: "star", size: 40, color: "#d93025", layer: "My drawing" });
    const dl2 = page.waitForEvent("download");
    await panel.getByRole("button", { name: "Export KML" }).click();
    const kml = readFileSync((await (await dl2).path()) as string, "utf8");
    expect(kml).toContain("<kml");
    expect(kml).toContain("<LineString>");

    // Remove one, then all.
    await panel.getByRole("button", { name: "Remove Point 2" }).click();
    await expect.poll(() => total(page)).toBe(2);
    await panel.getByRole("button", { name: "Remove all my data" }).click();
    await expect.poll(() => total(page)).toBe(0);
    await expect(panel).toContainText("Nothing added yet");
    await expect(panel.getByRole("button", { name: "Export GeoJSON" })).toBeDisabled();
  });

  test("layers survive a reload, can be hidden, and are not in the URL", async ({ page }) => {
    await openApp(page, QUERY);
    const panel = await openPanel(page);
    await panel.locator("#ud-file").setInputFiles(files("buoys.csv", "text/csv", fixture("buoys.csv")));
    await expect.poll(() => total(page)).toBe(2);
    await panel.getByRole("button", { name: "Hide buoys" }).click();
    expect(page.url()).not.toMatch(/buoys|userdata|csv/i);

    await page.reload();
    await page.waitForFunction(() => Boolean((window as unknown as { __mp?: unknown }).__mp));
    await expect.poll(() => total(page)).toBe(2);
    const visible = await page.evaluate(() => {
      const { map } = (window as unknown as { __mp: { map: { map: import("ol/Map").default } } }).__mp.map;
      return map
        .getLayers()
        .getArray()
        .filter((l) => l.get("role") === "user-data")
        .map((l) => l.getVisible());
    });
    expect(visible).toEqual([false]);
    const again = await openPanel(page);
    await expect(again.locator("[data-user-layer]")).toContainText("buoys");
    await again.getByRole("button", { name: "Remove buoys" }).click();
    await expect.poll(() => total(page)).toBe(0);
    await page.reload();
    await page.waitForFunction(() => Boolean((window as unknown as { __mp?: unknown }).__mp));
    expect(await total(page)).toBe(0);
  });

  test("a drop on the panel works and the panel has no serious accessibility violations", async ({
    page,
  }) => {
    await openApp(page, QUERY);
    const panel = await openPanel(page);
    await panel.evaluate((el, text) => {
      const dt = new DataTransfer();
      dt.items.add(new File([text], "buoys.csv", { type: "text/csv" }));
      const wrap = el.shadowRoot?.querySelector(".wrap") as HTMLElement;
      wrap.dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true }));
    }, fixture("buoys.csv"));
    await expect.poll(() => total(page)).toBe(2);
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(results.violations.filter((v) => v.impact === "serious" || v.impact === "critical")).toEqual([]);
  });

  test("phone: controls fit the screen and are at least 44px tall", async ({ page, isMobile }) => {
    test.skip(!isMobile, "phone project only");
    await openApp(page, QUERY);
    const panel = await openPanel(page);
    for (const name of ["Choose files", "Place points", "Draw a line", "Add point at map centre"]) {
      const box = await panel.getByRole("button", { name }).boundingBox();
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(43);
      expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(page.viewportSize()!.width + 1);
    }
    const scrollW = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(scrollW).toBeLessThanOrEqual(page.viewportSize()!.width);
  });
});
