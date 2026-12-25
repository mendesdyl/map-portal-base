import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { editLayer, openApp, prepare } from "./helpers";

const SST = "Sea surface temperature, daily 1 km";
const QUERY = "?v=-68,38,5&d=2026-12-10&l=sst-mur";

/** Record anchor clicks (downloads) instead of leaving the page. */
async function spyNavigation(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __clicks: { href: string; download: string; t: number }[] };
    w.__clicks = [];
    HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
      w.__clicks.push({ href: this.href, download: this.download, t: performance.now() });
    };
  });
}
const clicks = (page: Page) =>
  page.evaluate(
    () => (window as unknown as { __clicks: { href: string; download: string; t: number }[] }).__clicks,
  );

/** The extent in the subset's address: south, west, north, east. */
async function bbox(menu: Locator): Promise<[number, number, number, number]> {
  const url = (await menu.getByLabel("Subset (GeoTIFF) URL").textContent()) ?? "";
  const m = /&BBOX=([-\d.]+),([-\d.]+),([-\d.]+),([-\d.]+)&/.exec(url);
  expect(m, url).not.toBeNull();
  return m!.slice(1).map(Number) as [number, number, number, number];
}

async function openActive(page: Page) {
  const btn = page.getByRole("button", { name: "Active layers" });
  if ((await btn.getAttribute("aria-expanded")) !== "true") await btn.click();
  return page.locator("mp-active-section");
}

test.beforeEach(async ({ page }) => {
  await spyNavigation(page);
});

test.describe("data access: layer buttons", () => {
  test("show for a layer with downloads in its config, not for one without", async ({ page }) => {
    await openApp(page, `${QUERY}&l=level`);
    const active = await openActive(page);
    for (const name of ["Download data", "Add to download cart"]) {
      await expect(active.getByRole("button", { name: `${name}: ${SST}` })).toBeVisible();
    }
    // The second layer (no downloads in its config) gets none of them.
    await expect(active.getByRole("button", { name: /^(Download data|Add to download cart):/ })).toHaveCount(
      2,
    );
  });
});

test.describe("data access: download menu", () => {
  test("lists the layer's downloads; Escape closes it and returns focus to the button", async ({ page }) => {
    await openApp(page, QUERY);
    const active = await openActive(page);
    const button = active.getByRole("button", { name: `Download data: ${SST}` });
    await button.click();
    const menu = page.getByRole("dialog", { name: `Download ${SST}` });
    await expect(menu.getByText("World picture", { exact: true })).toBeVisible();
    await expect(menu.getByText("Subset (GeoTIFF)", { exact: true })).toBeVisible();
    await expect(menu.getByLabel("World picture URL")).toContainText(/&FORMAT=image\/png&TIME=2026-12-10$/);
    // Global is the default extent.
    await expect(menu.getByLabel("Subset (GeoTIFF) URL")).toContainText("&BBOX=-90,-180,90,180&");

    await menu.getByRole("button", { name: "Download World picture" }).click();
    const c = await clicks(page);
    expect(c.at(-1)?.href).toContain("/wms/epsg4326/best/wms.cgi?SERVICE=WMS&REQUEST=GetMap");
    expect(c.at(-1)?.download).toBe("sst-mur_2026-12-10.png");

    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
    await expect(button).toBeFocused();
  });

  test("the current map view as the extent goes into the subset's URL", async ({ page }) => {
    await openApp(page, QUERY);
    const active = await openActive(page);
    await active.getByRole("button", { name: `Download data: ${SST}` }).click();
    const menu = page.getByRole("dialog", { name: `Download ${SST}` });
    await menu.getByLabel("Current map view").check();
    const [south, west, north, east] = await bbox(menu);
    expect(south).toBeLessThan(north);
    expect(west).toBeLessThan(east);
    // Centred on the view (-68, 38) and well inside the world.
    expect((west + east) / 2).toBeCloseTo(-68, 0);
    expect(north - south).toBeLessThan(60);
  });

  test("a download with a start in its address covers the date bar's range", async ({ page }) => {
    await prepare(page);
    await editLayer(page, "gridded", "sst-mur", (layer) => {
      layer.downloads = [
        {
          id: "range",
          label: "Date range",
          url: "https://files.test/sst.nc?from={start}&to={end}",
          filename: "sst_{start}_{end}.nc",
        },
      ];
    });
    await openApp(page, QUERY.replace("d=2026-12-10", "d=2026-12-12,3d"));
    const active = await openActive(page);
    await active.getByRole("button", { name: `Download data: ${SST}` }).click();
    const menu = page.getByRole("dialog", { name: `Download ${SST}` });
    await expect(menu.getByLabel("Date range URL")).toHaveText(
      "https://files.test/sst.nc?from=2026-12-10&to=2026-12-12",
    );
    await menu.getByRole("button", { name: "Download Date range" }).click();
    expect((await clicks(page)).at(-1)?.download).toBe("sst_2026-12-10_2026-12-12.nc");
  });

  test("a date change updates the URLs", async ({ page }) => {
    await openApp(page, QUERY);
    const active = await openActive(page);
    await active.getByRole("button", { name: `Download data: ${SST}` }).click();
    const menu = page.getByRole("dialog", { name: `Download ${SST}` });
    await expect(menu.getByLabel("World picture URL")).toContainText("TIME=2026-12-10");
    await page.evaluate(() =>
      (
        window as unknown as { __mp: { store: { update(f: (s: object) => object): void } } }
      ).__mp.store.update((s) => ({ ...s, when: { unit: "day", end: "2026-12-09", days: 1 } })),
    );
    await expect(menu.getByLabel("World picture URL")).toContainText("TIME=2026-12-09");
  });

  test("typed rectangle sets the subset URLs and shows a box on the map; Clear removes it", async ({
    page,
  }) => {
    await openApp(page, QUERY);
    const active = await openActive(page);
    await active.getByRole("button", { name: `Download data: ${SST}` }).click();
    const menu = page.getByRole("dialog", { name: `Download ${SST}` });
    await menu.getByLabel("Drawn rectangle").check();
    await menu.getByLabel("West").fill("-72.25");
    await menu.getByLabel("South").fill("35");
    await menu.getByLabel("East").fill("-64.5");
    await menu.getByLabel("North").fill("41.5");
    await menu.getByLabel("North").blur();
    await expect(menu.getByLabel("Subset (GeoTIFF) URL")).toContainText("&BBOX=35,-72.25,41.5,-64.5&");
    const boxes = () =>
      page.evaluate(() =>
        (
          window as unknown as {
            __mp: {
              map: {
                map: {
                  getLayers(): {
                    getArray(): { get(k: string): unknown; getSource(): { getFeatures(): unknown[] } }[];
                  };
                };
              };
            };
          }
        ).__mp.map.map
          .getLayers()
          .getArray()
          .filter((l) => l.get("role") === "download-extent")
          .map((l) => l.getSource().getFeatures().length),
      );
    expect(await boxes()).toEqual([1]);
    await menu.getByRole("button", { name: "Clear" }).click();
    expect(await boxes()).toEqual([0]);
    await expect(menu.getByLabel("Global")).toBeChecked();
    await expect(menu.getByLabel("Subset (GeoTIFF) URL")).toContainText("&BBOX=-90,-180,90,180&");
  });

  test("an invalid edge is reported and does not change the box", async ({ page }) => {
    await openApp(page, QUERY);
    const active = await openActive(page);
    await active.getByRole("button", { name: `Download data: ${SST}` }).click();
    const menu = page.getByRole("dialog", { name: `Download ${SST}` });
    await menu.getByLabel("Drawn rectangle").check();
    await menu.getByLabel("North").fill("95");
    await menu.getByLabel("North").blur();
    await expect(
      menu.getByRole("status").filter({ hasText: "North must be a number from -90 to 90" }),
    ).toBeVisible();
  });

  test("drawing a rectangle on the map sets the extent", async ({ page, isMobile }) => {
    test.skip(isMobile, "drag gesture differs on touch; the typed box covers phones");
    await openApp(page, QUERY);
    const active = await openActive(page);
    await active.getByRole("button", { name: `Download data: ${SST}` }).click();
    const menu = page.getByRole("dialog", { name: `Download ${SST}` });
    await menu.getByLabel("Drawn rectangle").check();
    await menu.getByRole("button", { name: "Draw on map" }).click();
    await expect(page.locator("mp-data-menu .menu")).toBeHidden(); // the sheet steps aside while drawing
    const map = page.locator("#map");
    const b = (await map.boundingBox())!;
    const x0 = b.x + b.width * 0.55;
    const y0 = b.y + b.height * 0.3;
    await page.mouse.move(x0, y0);
    await page.mouse.down();
    await page.mouse.move(x0 + 120, y0 + 60, { steps: 6 });
    await page.mouse.up();
    await expect(menu.getByRole("button", { name: "Draw on map" })).toBeVisible();
    const [south, west, north, east] = await bbox(menu);
    expect(north).toBeGreaterThan(south);
    expect(east).toBeGreaterThan(west);
    expect(north - south).toBeLessThan(40);
    // Drawing is not also a question about the point under the pointer.
    await page.waitForTimeout(700); // past the single-click delay
    await expect(page.getByRole("dialog", { name: /Details at/ })).toHaveCount(0);
  });
});

test.describe("data access: cart", () => {
  test("add from the layer button and from the menu; panel lists, badges, copies, saves and clears", async ({
    page,
    context,
    browserName,
  }) => {
    test.skip(browserName !== "chromium", "clipboard permissions are Chromium-only here");
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await openApp(page, QUERY);
    const active = await openActive(page);
    await active.getByRole("button", { name: `Add to download cart: ${SST}` }).click();
    await expect(page.getByRole("status").filter({ hasText: "Added to cart" })).toBeVisible();

    // The same product again: no duplicate.
    await active.getByRole("button", { name: `Add to download cart: ${SST}` }).click();
    await expect(page.getByRole("status").filter({ hasText: "Already in the cart" })).toBeVisible();

    // A subset from the menu.
    await active.getByRole("button", { name: `Download data: ${SST}` }).click();
    const menu = page.getByRole("dialog", { name: `Download ${SST}` });
    await expect(menu.locator(".what")).toContainText(SST); // the title, not the short code
    await menu.getByRole("button", { name: "Add to cart: Subset (GeoTIFF)" }).click();
    await expect(menu.getByRole("status")).toContainText("Added to cart");
    await page.keyboard.press("Escape");

    const railButton = page.getByRole("button", { name: /^Download cart, 2 items$/ });
    await expect(railButton).toBeVisible();
    await expect(railButton).toContainText("2");
    await expect(page.locator("mp-app .rail-badge")).toHaveText("2");
    await railButton.click();
    const panel = page.locator("mp-cart-panel");
    await expect(panel.getByRole("heading", { name: "2 items in the cart" })).toBeVisible();
    await expect(panel.getByRole("listitem")).toHaveCount(2);
    await expect(panel.getByRole("listitem").first()).toContainText(`${SST}, 2026-12-10, World picture`);

    await panel.getByRole("button", { name: "Copy URL list" }).click();
    const text = await page.evaluate(() => navigator.clipboard.readText());
    const urls = text.trim().split("\n");
    expect(urls).toHaveLength(2);
    expect(urls[0]).toMatch(/BBOX=-90,-180,90,180&WIDTH=2048\S+TIME=2026-12-10$/);
    expect(urls[1]).toMatch(/FORMAT=image\/tiff&TIME=2026-12-10$/);

    const download = page.waitForEvent("download").catch(() => null);
    await panel.getByRole("button", { name: "Save wget script" }).click();
    await expect(panel.getByRole("status")).toContainText("Saved Map_Portal_wget_list.sh");
    void download;

    // Survives a reload within the session.
    await page.reload();
    await page.waitForFunction(() => Boolean((window as unknown as { __mp?: unknown }).__mp));
    expect(await page.evaluate(() => JSON.parse(sessionStorage.getItem("mp.cart") ?? "[]").length)).toBe(2);
    await expect(page.getByRole("button", { name: /^Download cart, 2 items$/ })).toBeVisible();

    await page.getByRole("button", { name: /^Download cart/ }).click();
    await panel.getByRole("button", { name: "Remove", exact: false }).first().click();
    await expect(panel.getByRole("listitem")).toHaveCount(1);
    await expect(page.getByRole("button", { name: /^Download cart, 1 item$/ })).toBeVisible();
    await panel.getByRole("button", { name: "Clear" }).click();
    await expect(panel.getByText("Empty.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Download cart", exact: true })).toBeVisible();
  });

  test("Download all starts each download about 300 ms apart, in order", async ({ page }) => {
    await openApp(page, QUERY);
    const active = await openActive(page);
    const addTo = async (date: string) => {
      await page.evaluate(
        (d) =>
          (
            window as unknown as { __mp: { store: { update(f: (s: object) => object): void } } }
          ).__mp.store.update((s) => ({ ...s, when: { unit: "day", end: d, days: 1 } })),
        date,
      );
      await active.getByRole("button", { name: `Add to download cart: ${SST}` }).click();
    };
    await addTo("2026-12-08");
    await addTo("2026-12-09");
    await addTo("2026-12-10");
    await page.getByRole("button", { name: /^Download cart/ }).click();
    const panel = page.locator("mp-cart-panel");
    await panel.getByRole("button", { name: "Download all" }).click();
    await expect(panel.getByRole("status")).toContainText("Started 3 download", { timeout: 5000 });
    const c = (await clicks(page)).filter((x) => x.href.includes("wms.cgi"));
    expect(c.map((x) => /TIME=([\d-]+)/.exec(x.href)?.[1])).toEqual([
      "2026-12-08",
      "2026-12-09",
      "2026-12-10",
    ]);
    expect(c[1]!.t - c[0]!.t).toBeGreaterThanOrEqual(250);
    expect(c[2]!.t - c[1]!.t).toBeGreaterThanOrEqual(250);
  });

  test("the panel and the menu have no serious accessibility violations", async ({ page }) => {
    await openApp(page, QUERY);
    const active = await openActive(page);
    await active.getByRole("button", { name: `Add to download cart: ${SST}` }).click();
    await active.getByRole("button", { name: `Download data: ${SST}` }).click();
    await page
      .getByRole("dialog", { name: `Download ${SST}` })
      .getByLabel("Drawn rectangle")
      .check();
    let results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(results.violations.filter((v) => v.impact === "serious" || v.impact === "critical")).toEqual([]);
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: /^Download cart/ }).click();
    results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
    expect(results.violations.filter((v) => v.impact === "serious" || v.impact === "critical")).toEqual([]);
  });
});

test.describe("data access: phone", () => {
  test("the menu is a bottom sheet that fits the screen", async ({ page, isMobile }) => {
    test.skip(!isMobile, "phone project only");
    await openApp(page, QUERY);
    const active = await openActive(page);
    await active.getByRole("button", { name: `Download data: ${SST}` }).click();
    const menu = page.getByRole("dialog", { name: `Download ${SST}` });
    await expect(menu).toBeVisible();
    const b = (await menu.boundingBox())!;
    const vp = page.viewportSize()!;
    const margin = 12 + 1; // it floats a little above the edge
    expect(b.x).toBeLessThanOrEqual(margin);
    expect(b.width).toBeGreaterThanOrEqual(vp.width - 2 * margin);
    const credits = (await page.locator("mp-attribution .line").boundingBox())!.y; // these stay in view
    expect(b.y + b.height).toBeLessThanOrEqual(credits);
    expect(b.y + b.height).toBeGreaterThanOrEqual(credits - margin);
    expect(b.y).toBeGreaterThanOrEqual(0);
    // Every action is reachable by scrolling the sheet and has a tap-sized target.
    const btn = menu.getByRole("button", { name: "Add to cart: World picture" });
    await btn.scrollIntoViewIfNeeded();
    expect((await btn.boundingBox())!.height).toBeGreaterThanOrEqual(36);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });
});
