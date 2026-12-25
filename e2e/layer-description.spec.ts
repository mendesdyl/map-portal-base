import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { editLayer, openApp, prepare } from "./helpers";

// The layer description: the service in use, a replacement's own words, and the layer's dates. Nothing here
// calls a real server: descriptions are answered by the test.
const TITLE = "Sea surface temperature, daily 1 km";
const QUERY = "?l=sst-mur&d=2026-12-10";
const DESCRIPTION = "https://worldview.earthdata.nasa.gov/config/metadata/layers/test/layer.html";
const cors = { "access-control-allow-origin": "*" };
const fixture = (name: string) => readFileSync(new URL(name, import.meta.url), "utf8");
const notFound = fixture("../src/services/fixtures/description-worldview-notfound.html");

/** Give the layer a replacement service (in memory; the config files are untouched). */
async function addFallback(page: Page) {
  await prepare(page);
  await editLayer(page, "gridded", "sst-mur", (layer) => {
    layer.fallbacks = [
      {
        service: "esri",
        source: layer.source,
        product: "Finer analysis",
        differs: "A finer analysis from another team.",
        url: "https://example.test/finer",
        description: { format: "worldview-html", url: DESCRIPTION },
      },
    ];
  });
}

const switchToFallback = (page: Page) =>
  page.evaluate(() => {
    const cw = (window as unknown as { __cw: import("../src/ui/context").AppContext }).__cw;
    cw.active.set(cw.store.get().layers[0]!.uid, { index: 1, status: "ok" });
  });

async function openDescription(page: Page) {
  const rail = page.locator('cw-app [data-panel="layers"]');
  if ((await rail.getAttribute("aria-expanded")) !== "true") await rail.click(); // phones start closed
  await page
    .locator("cw-layers-panel")
    .getByRole("button", { name: `Layer description: ${TITLE}`, exact: true })
    .click();
  const dialog = page.getByRole("dialog", { name: TITLE });
  await expect(dialog).toBeVisible();
  return dialog;
}

test("shows the service in use, the layer's facts and no serious axe findings", async ({ page }) => {
  await openApp(page, QUERY);
  const dialog = await openDescription(page);
  await expect(dialog.locator("[data-role=via]")).toContainText("NASA GIBS");
  await expect(
    dialog.getByRole("link", { name: /NASA GIBS \(Global Imagery Browse Services\)/ }),
  ).toBeVisible();
  await expect(dialog.getByRole("link", { name: /^DOI/ })).toHaveAttribute(
    "href",
    "https://doi.org/10.5067/GHGMR-4FJ04",
  );
  await expect(dialog.locator("[data-role=dates] li")).toHaveCount(2); // the layer's own service and its backup
  const overflow = await dialog.evaluate((d) => d.scrollWidth - d.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  const axe = await new AxeBuilder({ page }).include("cw-info-dialog").analyze();
  expect(axe.violations.filter((v) => v.impact === "serious" || v.impact === "critical")).toEqual([]);
});

test("follows a switch to a replacement and shows its sanitised description", async ({ page }) => {
  await addFallback(page);
  await page.route(DESCRIPTION, (route) =>
    route.fulfill({
      contentType: "text/html",
      headers: cors,
      body: '<p>Made from <a href="other.html">many sensors</a>.<img src="x" onerror="window.__pwned=1"><script>window.__pwned=1</script></p>',
    }),
  );
  await openApp(page, QUERY);
  const dialog = await openDescription(page);
  await switchToFallback(page);
  await expect(dialog.locator("[data-role=via]")).toContainText("Esri");
  await expect(dialog.getByText("A finer analysis from another team.")).toBeVisible();
  await expect(dialog.getByRole("link", { name: /Finer analysis/ })).toBeVisible();
  await expect(dialog.getByRole("status").filter({ hasText: "could not draw this date" })).toContainText(
    "NASA GIBS",
  );
  await expect(dialog.locator("[data-role=credit]")).toContainText("Esri");
  await expect(dialog.getByRole("heading", { name: "Description from Esri" })).toBeVisible();
  const link = dialog.getByRole("link", { name: "many sensors" });
  await expect(link).toHaveAttribute("href", new URL("other.html", DESCRIPTION).href);
  await expect(link).toHaveAttribute("rel", "noopener noreferrer");
  await expect(dialog.locator("[data-role=about] script, [data-role=about] [onerror]")).toHaveCount(0);
  expect(await page.evaluate(() => (window as { __pwned?: number }).__pwned)).toBeUndefined();
});

test("a 'Page not found' answer leaves only the source link", async ({ page }) => {
  await addFallback(page);
  await page.route(DESCRIPTION, (route) =>
    route.fulfill({ contentType: "text/html", headers: cors, body: notFound }),
  );
  await openApp(page, QUERY);
  const dialog = await openDescription(page);
  await switchToFallback(page);
  await expect(dialog.getByText("The description could not be loaded.")).toBeVisible();
  await expect(dialog.getByRole("link", { name: /Source of this description/ })).toBeVisible();
  await expect(dialog.getByText("Page not found")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
});
