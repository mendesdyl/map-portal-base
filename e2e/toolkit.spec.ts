import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { expandLegend, openApp, prepare, state } from "./helpers";

async function openToolkit(page: Page) {
  await page.getByRole("button", { name: "Toolkit", exact: true }).click();
  const panel = page.locator("mp-toolkit-panel");
  await expect(panel).toBeVisible();
  return panel;
}

test.describe("toolkit", () => {
  test("lists the modules, adds a layer to the map and the URL", async ({ page }) => {
    const requested = await prepare(page);
    await openApp(page);
    const panel = await openToolkit(page);
    const picker = panel.getByLabel("Choose a toolkit module");
    await expect(picker.locator("option")).toHaveText(["Places", "Map services", "Sea surface temperature"]);
    await panel.getByLabel("Time zones").check();
    expect((await state(page)).layers.map((l) => l.id)).toContain("time-zones");
    await expect.poll(() => requested.some((u) => u.includes("WorldTimeZones/MapServer/export"))).toBe(true);
    await expect(page).toHaveURL(/time-zones/);
    // It shows up in Active layers and in the Source line.
    await page.getByRole("button", { name: /^Active layers/ }).click();
    await expect(page.locator("mp-active-section")).toContainText("Time zones");
    await expect(page.locator("mp-attribution")).toContainText("Esri");
    // Add a second one, and take the first off again.
    await page.getByRole("button", { name: "Toolkit", exact: true }).click();
    await panel.getByLabel("Cities of the world").check();
    await expect.poll(() => requested.some((u) => u.includes("SampleWorldCities"))).toBe(true);
    await panel.getByLabel("Time zones").uncheck();
    const ids = (await state(page)).layers.map((l) => l.id);
    expect(ids).toContain("cities");
    expect(ids).not.toContain("time-zones");
  });

  test("a module with links opens them in a new tab; one with text shows it with its layers", async ({
    page,
  }) => {
    await openApp(page);
    const panel = await openToolkit(page);
    const picker = panel.getByLabel("Choose a toolkit module");
    await picker.selectOption("services");
    for (const [name, href] of [
      ["NASA GIBS", "https://nasa-gibs.github.io/gibs-api-docs/"],
      ["NASA Worldview", "https://worldview.earthdata.nasa.gov/"],
      ["Esri sample server", "https://sampleserver6.arcgisonline.com/arcgis/rest/services"],
    ] as const) {
      const a = panel.getByRole("link", { name: new RegExp(`^${name}`) });
      await expect(a).toHaveAttribute("href", href);
      await expect(a).toHaveAttribute("target", "_blank");
      await expect(a).toHaveAttribute("rel", /noopener/);
    }
    await picker.selectOption("sea-temperature");
    await expect(panel).toContainText("the 25 km layer ended in 2020");
    await panel.getByLabel("Sea surface temperature, daily 1 km").check();
    expect((await state(page)).layers.map((l) => l.id)).toContain("sst-mur");
  });

  test("the chosen module is still open when the panel is opened again", async ({ page }) => {
    await openApp(page);
    const panel = await openToolkit(page);
    await panel.getByLabel("Choose a toolkit module").selectOption("services");
    await page.keyboard.press("Escape");
    await expect(panel).toHaveCount(0);
    await openToolkit(page);
    await expect(panel.getByLabel("Choose a toolkit module")).toHaveValue("services");
  });

  test("works by keyboard, fits the screen and has no serious accessibility violations", async ({ page }) => {
    await openApp(page);
    const panel = await openToolkit(page);
    const box = panel.getByLabel("Cities of the world");
    await box.focus();
    await page.keyboard.press("Space");
    await expect(box).toBeChecked();
    for (const id of ["places", "services", "sea-temperature"]) {
      await panel.getByLabel("Choose a toolkit module").selectOption(id);
      expect(await panel.evaluate((el) => el.scrollWidth > el.clientWidth + 1)).toBe(false);
      const r = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
        .analyze();
      expect(r.violations.filter((v) => v.impact === "serious" || v.impact === "critical")).toEqual([]);
    }
  });
});

test.describe("points coloured by class (snapshot-points)", () => {
  test("load from the site's own file, show their classes in the legend and open a popup", async ({
    page,
  }) => {
    // Aconcagua (6,961 m) is in the middle of the map.
    await openApp(page, "?v=-70.0112,-32.6532,6&l=summits");
    const legend = await expandLegend(page);
    await expect(legend).toContainText("Summits");
    for (const label of ["High", "Higher", "Highest", "Not known"])
      await expect(legend.locator(".classes").getByText(label, { exact: true })).toBeVisible();
    await expect(legend.locator(".classes")).toContainText("5000 to 7000 m");

    await page.waitForFunction(() =>
      (
        window as unknown as { __mp: { map: { dataGroup: import("ol/layer/Group").default } } }
      ).__mp.map.dataGroup
        .getLayers()
        .getArray()
        .some(
          (l) => ((l as import("ol/layer/Vector").default).getSource?.()?.getFeatures?.().length ?? 0) > 0,
        ),
    );
    const b = (await page.locator("#map").boundingBox())!;
    await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
    const popup = page.getByRole("dialog", { name: /Details at/ });
    await expect(popup).toContainText("Aconcagua");
    await expect(popup).toContainText("South America");
  });
});
