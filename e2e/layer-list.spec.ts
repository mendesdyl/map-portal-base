import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { editLayer, layerToggle, openApp, openOnTheMap, openTo, prepare, setLayer, state } from "./helpers";

const NAME = "Sea surface temperature, daily 1 km";

async function clearLayers(page: Page) {
  await page.evaluate(() =>
    (window as unknown as { __mp: { store: { update(f: (s: object) => object): void } } }).__mp.store.update(
      (s) => ({ ...s, layers: [], selected: null }),
    ),
  );
}

/** Open Layers with the shortcut, add NAME through the search box, then clear the search. */
async function addFromList(page: Page) {
  await page.keyboard.press("l");
  const panel = page.locator("mp-layers-panel");
  await panel.getByRole("searchbox").fill("daily 1 km");
  await setLayer(panel, NAME, true);
  await panel.getByRole("searchbox").fill("");
  await expect(panel.locator(".count").first()).toHaveText("1");
  return panel;
}

async function removeViaLegend(page: Page) {
  await page.keyboard.press("Escape"); // the drawer covers the legend on phones
  const legend = page.locator("mp-legend");
  const header = legend.getByRole("button", { name: /^Legend/ });
  if ((await header.first().getAttribute("aria-expanded")) === "false") await header.first().click();
  await legend.getByRole("button", { name: new RegExp(`^Remove ${NAME.replace(/[()]/g, "\\$&")}`) }).click();
  expect((await state(page)).layers).toHaveLength(0);
}

test.describe("layer list stays in step with the legend", () => {
  test("removing a layer while another panel was showing unticks it in the list", async ({ page }) => {
    await openApp(page);
    await clearLayers(page);
    const panel = await addFromList(page);
    await page.locator('mp-app [data-panel="basemaps"]').click(); // Layers is detached from the DOM now
    await expect(panel).not.toBeAttached();
    await removeViaLegend(page);
    await page.keyboard.press("l");
    await expect(layerToggle(panel, NAME, true)).toHaveAttribute("aria-pressed", "false");
    await expect(panel.locator(".count")).toHaveCount(0);
  });

  test("removing a layer while the drawer was closed unticks it in the list", async ({ page }) => {
    await openApp(page);
    await clearLayers(page);
    const panel = await addFromList(page);
    await page.keyboard.press("Escape");
    await removeViaLegend(page);
    await page.keyboard.press("l");
    await expect(layerToggle(panel, NAME, true)).toHaveAttribute("aria-pressed", "false");
    await expect(panel.locator(".count")).toHaveCount(0);
  });

  test("removing a layer while the list is open updates it at once", async ({ page, isMobile }) => {
    test.skip(isMobile, "the drawer covers the legend on phones");
    await openApp(page);
    await clearLayers(page);
    const panel = await addFromList(page);
    const legend = page.locator("mp-legend");
    const header = legend.getByRole("button", { name: /^Legend/ });
    if ((await header.first().getAttribute("aria-expanded")) === "false") await header.first().click();
    await legend.getByRole("button", { name: /^Remove Sea surface temperature/ }).click();
    await expect(layerToggle(panel, NAME, true)).toHaveAttribute("aria-pressed", "false");
    await expect(panel.locator(".count")).toHaveCount(0);
  });

  test("the Active layers panel and rail count are current after a removal made elsewhere", async ({
    page,
  }) => {
    await openApp(page);
    await clearLayers(page);
    await addFromList(page);
    await page.locator('mp-app [data-panel="active"]').click();
    await expect(page.locator("mp-active-section")).toContainText(NAME);
    await page.locator('mp-app [data-panel="layers"]').click();
    await removeViaLegend(page);
    await expect(page.locator('mp-app [data-panel="active"]')).toHaveAttribute(
      "aria-label",
      "Active layers (0)",
    );
    await page.locator('mp-app [data-panel="active"]').click();
    await expect(page.locator("mp-active-section")).not.toContainText(NAME);
  });
});

test.describe("(i) button in the layer list", () => {
  test("opens the layer description dialog, Esc closes it and focus returns, toggle unchanged", async ({
    page,
  }) => {
    await openApp(page);
    await clearLayers(page);
    await page.keyboard.press("l");
    const panel = page.locator("mp-layers-panel");
    await panel.getByRole("searchbox").fill("daily 1 km");
    const btn = panel.getByRole("button", { name: `Layer description: ${NAME}`, exact: true });
    await expect(btn).toHaveAttribute("title", "Layer description");
    await btn.click();
    const dialog = page.locator("mp-info-dialog dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("heading", { level: 2 })).toContainText(NAME);
    expect((await state(page)).layers).toHaveLength(0);
    await expect(layerToggle(panel, NAME, true)).toHaveAttribute("aria-pressed", "false");
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(btn).toBeFocused();
    await expect(page.locator('mp-app [data-panel="layers"]')).toHaveAttribute("aria-expanded", "true");
  });

  test("is reachable by Tab and opens with Enter and Space", async ({ page, isMobile }) => {
    test.skip(isMobile, "keyboard flow");
    await openApp(page);
    await page.keyboard.press("l");
    const panel = page.locator("mp-layers-panel");
    await panel.getByRole("searchbox").fill("daily 1 km");
    await layerToggle(panel, NAME).focus();
    await page.keyboard.press("Tab");
    const btn = panel.getByRole("button", { name: `Layer description: ${NAME}`, exact: true });
    await expect(btn).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.locator("mp-info-dialog dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(btn).toBeFocused();
    await page.keyboard.press("Space");
    await expect(page.locator("mp-info-dialog dialog")).toBeVisible();
    const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
    expect(results.violations.filter((v) => v.impact === "serious" || v.impact === "critical")).toEqual([]);
  });

  test("has a touch target of at least 40px on phones", async ({ page, isMobile }) => {
    test.skip(!isMobile, "phone only");
    await openApp(page);
    await page.locator('mp-app [data-panel="layers"]').click();
    const panel = page.locator("mp-layers-panel");
    await panel.getByRole("searchbox").fill("daily 1 km");
    const box = (await panel
      .getByRole("button", { name: `Layer description: ${NAME}`, exact: true })
      .boundingBox())!;
    expect(box.width).toBeGreaterThanOrEqual(40);
    expect(box.height).toBeGreaterThanOrEqual(40);
  });
});

test.describe("shared To date", () => {
  test("d2= in a link fills the date bar's To date and stays in the URL", async ({ page }) => {
    await openApp(page, "?d=2026-12-10&d2=2026-12-12&l=sst-mur");
    await expect(page.getByLabel("To", { exact: true })).toBeVisible();
    await expect(page.getByLabel("To", { exact: true })).toHaveValue("2026-12-12");
    await expect.poll(() => page.url()).toContain("d2=2026-12-12");
  });

  test("a download with an end date uses the date bar's To date (no separate field in the menu)", async ({
    page,
  }) => {
    await prepare(page);
    await editLayer(page, "gridded", "sst-mur", (layer) => {
      layer.downloads = [
        { id: "series", label: "Series", url: "https://data.example/series?from={start}&to={end}" },
      ];
    });
    await openApp(page, "?v=-68,38,5&d=2026-12-10&l=sst-mur");
    const to = await openTo(page);
    await to.fill("2026-12-12");
    await to.dispatchEvent("change");
    const section = await openOnTheMap(page);
    await section.getByRole("button", { name: `Download data: ${NAME}` }).click();
    const menu = page.getByRole("dialog", { name: `Download ${NAME}` });
    await expect(menu.getByLabel("To (optional)")).toHaveCount(0);
    await expect(menu.getByLabel("Series URL")).toHaveText(
      "https://data.example/series?from=2026-12-10&to=2026-12-12",
    );
  });
});

const ENDED = "Sea surface temperature, daily 25 km (ended)"; // no backup service

/** Serves latest.json with some layers' entries replaced (null removes one), so these tests don't depend on its contents. */
async function patchLatest(page: Page, entries: Record<string, { start?: string; latest: string } | null>) {
  await page.route("**/snapshots/latest.json", async (route) => {
    const res = await route.fetch();
    const body = (await res.json()) as { layers: Record<string, unknown> };
    const layers = Object.fromEntries(
      Object.entries({ ...body.layers, ...entries }).filter(([, entry]) => entry !== null),
    );
    await route.fulfill({ response: res, json: { ...body, layers } });
  });
}

async function searchEnded(page: Page) {
  await page.keyboard.press("l");
  const panel = page.locator("mp-layers-panel");
  await panel.getByRole("searchbox").fill("daily 25 km");
  const row = panel.locator("li.row").filter({ has: layerToggle(page, ENDED) });
  await expect(row).toHaveCount(1);
  return { panel, row };
}

test.describe("ended layers in the layer list", () => {
  test("show their date range under the name, muted, with no red badge", async ({ page }) => {
    await patchLatest(page, { "sst-oi": { start: "2012-07-09", latest: "2019-02-28" } });
    await openApp(page);
    const { panel, row } = await searchEnded(page);
    const range = row.locator("mp-date-tag button.date-tag");
    await expect(range).toHaveText("2012-07-09 to 2019-02-28");
    await expect(range).toHaveAccessibleName("Product ended. Dates with data: 2012-07-09 to 2019-02-28");
    await expect(panel.locator(".badge.ended")).toHaveCount(0);
    await expect(row.locator(".badge")).toHaveCount(0);
    const name = (await row.locator(".name").boundingBox())!;
    const tag = (await range.boundingBox())!;
    expect(tag.y).toBeGreaterThanOrEqual(name.y + name.height - 1);
    // Muted text colour, not the error red.
    const [rangeColour, errorColour] = await row.evaluate((el) => {
      const probe = document.createElement("span");
      probe.style.color = "var(--mp-error)";
      document.body.append(probe);
      const err = getComputedStyle(probe).color;
      probe.remove();
      const tag = el.querySelector("mp-date-tag")!.shadowRoot!.querySelector(".date-tag")!;
      return [getComputedStyle(tag).color, err];
    });
    expect(rangeColour).not.toBe(errorColour);
    const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
    expect(results.violations.filter((v) => v.impact === "serious" || v.impact === "critical")).toEqual([]);
  });

  test('without a first date it reads "until …"', async ({ page }) => {
    await patchLatest(page, { "sst-oi": { latest: "2019-02-28" } });
    await openApp(page);
    const { row } = await searchEnded(page);
    await expect(row.locator("mp-date-tag button")).toHaveText("until 2019-02-28");
  });

  test("the range comes from the status note or title when no snapshot knows the layer", async ({ page }) => {
    await patchLatest(page, { "sst-oi": null });
    await openApp(page);
    const { row } = await searchEnded(page);
    await expect(row.locator("mp-date-tag button")).toHaveText("until 2020-04-04"); // its status note
  });
});

test.describe("layer list scroll area", () => {
  test("the (i) button is pinned to the card's right edge and clear of the scrollbar", async ({ page }) => {
    await page.setViewportSize({ width: page.viewportSize()!.width, height: 440 }); // short: the list scrolls
    await openApp(page);
    await page.keyboard.press("l");
    const panel = page.locator("mp-layers-panel");
    await panel.getByRole("searchbox").fill("sea");
    const rows = panel.locator("li.row").filter({ has: page.locator(".info") });
    await expect(rows.first()).toBeVisible();
    const scroller = page.locator("mp-layers-panel .scroll");
    const overflows = await scroller.evaluate((el) => el.scrollHeight > el.clientHeight);
    expect(overflows).toBe(true); // the case where a scrollbar could cover the button
    const clientRight = await scroller.evaluate((el) => el.getBoundingClientRect().left + el.clientWidth);
    for (const i of [0, 1, 2]) {
      const row = (await rows.nth(i).boundingBox())!;
      const btn = (await rows.nth(i).locator(".info").boundingBox())!;
      expect(row.x + row.width - (btn.x + btn.width)).toBeLessThanOrEqual(12);
      expect(btn.x + btn.width).toBeLessThanOrEqual(clientRight);
    }
    const thin = await scroller.evaluate((el) => getComputedStyle(el).scrollbarWidth);
    expect(thin).toBe("thin");
  });
});

test.describe("drawer width cap", () => {
  for (const vp of [
    { width: 1280, height: 800 },
    { width: 900, height: 700 },
    { width: 740, height: 700 },
  ]) {
    test(`the drawer stays within two thirds of a ${vp.width}x${vp.height} window`, async ({
      page,
      isMobile,
    }) => {
      test.skip(isMobile, "phones use the full-width sheet");
      await page.setViewportSize(vp);
      await openApp(page);
      await page.keyboard.press("l");
      const box = (await page.locator("mp-app .drawer-pos").boundingBox())!;
      expect(box.x + box.width).toBeLessThanOrEqual((vp.width * 2) / 3 + 1);
      for (const id of ["active", "toolkit", "userdata", "cart", "basemaps"]) {
        const btn = page.locator(`mp-app [data-panel="${id}"]`);
        if (!(await btn.count())) continue;
        await btn.click();
        const b = (await page.locator("mp-app .drawer-pos").boundingBox())!;
        expect(b.x + b.width).toBeLessThanOrEqual((vp.width * 2) / 3 + 1);
        const overflow = await page
          .locator("mp-app .drawer-body")
          .evaluate((el) => el.scrollWidth - el.clientWidth);
        expect(overflow).toBeLessThanOrEqual(1);
      }
    });
  }

  test("the download menu opened from a panel stays within two thirds too", async ({ page, isMobile }) => {
    test.skip(isMobile, "the menu is a bottom sheet on phones");
    await page.setViewportSize({ width: 900, height: 700 });
    await openApp(page, "?v=-68,38,5&d=2026-12-10&l=sst-mur");
    const section = await openOnTheMap(page);
    await section.getByRole("button", { name: `Download data: ${NAME}` }).click();
    const menu = page.getByRole("dialog", { name: `Download ${NAME}` });
    await expect(menu).toBeVisible();
    const b = (await menu.boundingBox())!;
    expect(b.x + b.width).toBeLessThanOrEqual((900 * 2) / 3 + 1);
  });
});
