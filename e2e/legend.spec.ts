import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { editLayer, expandLegend, openApp, prepare, state } from "./helpers";
import { makePng } from "./png";

async function twoLayers(page: Page) {
  await openApp(page);
  await page.evaluate(() =>
    (window as unknown as { __mp: { store: { update(f: (s: object) => object): void } } }).__mp.store.update(
      (s) => ({
        ...s,
        layers: [
          { uid: "u-a", id: "sst-mur", opacity: 1, visible: true },
          { uid: "u-b", id: "level", opacity: 1, visible: true },
        ],
        selected: "u-b",
      }),
    ),
  );
  await page.keyboard.press("Escape"); // the drawer covers the legend on phones
  const legend = page.locator("mp-legend");
  const header = legend.getByRole("button", { name: /^Legend/ });
  if ((await header.first().getAttribute("aria-expanded")) === "false") await header.first().click();
  return legend;
}

/** Give the picture layer a legend image of its service. */
async function legendImage(page: Page) {
  await prepare(page);
  await editLayer(page, "imagery", "truecolor", (layer) => {
    layer.legend = { url: "https://legend.test/scale.png" };
  });
  await page.route("https://legend.test/scale.png", (r) =>
    r.fulfill({ contentType: "image/png", body: makePng(120, () => [200, 200, 200, 255]) }),
  );
}

test.describe("legend", () => {
  test("loads open but collapsed on desktop: toggle and close only, no colour bar", async ({
    page,
  }, info) => {
    test.skip(info.project.name === "phone", "phones are covered by the same collapsed default");
    await page.setViewportSize({ width: 1280, height: 800 });
    await openApp(page);
    await page.evaluate(() =>
      (
        window as unknown as { __mp: { store: { update(f: (s: object) => object): void } } }
      ).__mp.store.update((s) => ({
        ...s,
        layers: [{ uid: "u-a", id: "sst-mur", opacity: 1, visible: true }],
      })),
    );
    const legend = page.locator("mp-legend");
    const toggle = legend.getByRole("button", { name: "Legend (1)" });
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(legend.getByRole("button", { name: "Close legend" })).toBeVisible();
    await expect(legend.locator("img")).toHaveCount(0);
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await expect(legend.locator(".name").first()).toBeVisible();
  });

  test("remove control is a minus icon with a delayed tooltip", async ({ page, isMobile }) => {
    const legend = await twoLayers(page);
    const rm = legend.getByRole("button", { name: /^Remove Sea surface temperature/ });
    await expect(rm).toHaveAccessibleName("Remove Sea surface temperature, daily 1 km from the viewer");
    await expect(rm.locator("svg")).toHaveCount(1);
    await expect(legend.getByRole("button", { name: "Close legend" })).toBeVisible(); // distinct control
    const tip = legend.locator("[role=tooltip]");
    await expect(rm).toHaveAttribute("aria-describedby", (await tip.getAttribute("id")) ?? "");
    if (isMobile) {
      const box = (await rm.boundingBox())!;
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
      return;
    }
    await rm.hover();
    await page.waitForTimeout(150);
    await expect(tip).toBeHidden(); // not instant
    await expect(tip).toBeVisible({ timeout: 2000 });
    await expect(tip).toHaveText("Remove this layer from the viewer");
    await page.keyboard.press("Escape");
    await expect(tip).toBeHidden();
    await page.mouse.move(5, 5);
    // keyboard focus shows it too, and blur hides it
    await rm.focus();
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Tab");
    await expect(tip).toBeVisible({ timeout: 2000 });
    await page.keyboard.press("Tab");
    await expect(tip).toBeHidden();
  });

  test("clicking a name opens that layer only; the Legend header still toggles the panel", async ({
    page,
  }) => {
    const legend = await twoLayers(page);
    const nameA = legend.getByRole("button", { name: "SST 1 km", exact: true });
    const nameB = legend.getByRole("button", { name: "Sea level anomaly", exact: true });
    const scales = legend.locator("figure.own [role=img]");
    // newest layer (last added, u-b) is open by default
    await expect(nameB).toHaveAttribute("aria-expanded", "true");
    await expect(nameA).toHaveAttribute("aria-expanded", "false");
    await expect(scales).toHaveCount(1);
    await expect(scales).toHaveAttribute("aria-label", "Palette: -0.5 to 0.5 meters");
    await nameA.click();
    await expect(nameA).toHaveAttribute("aria-expanded", "true");
    await expect(nameB).toHaveAttribute("aria-expanded", "false");
    await expect(scales).toHaveCount(1);
    await expect(scales).toHaveAttribute("aria-label", "Palette: 273 to 305 kelvin");
    await nameA.click();
    await expect(scales).toHaveCount(0);
    // header toggles the whole legend
    const header = legend.getByRole("button", { name: /^Legend/ });
    await header.click();
    await expect(nameA).toBeHidden();
    await expect(header).toHaveAttribute("aria-expanded", "false");
    await header.click();
    await expect(nameA).toBeVisible();
    expect((await state(page)).layers).toHaveLength(2);
  });

  test("the legend image settling in does not shift the layout (CLS ~ 0)", async ({ page, isMobile }) => {
    test.skip(isMobile, "the legend starts collapsed on phones, so nothing settles in");
    await page.addInitScript(() => {
      (window as unknown as { __cls: number }).__cls = 0;
      new PerformanceObserver((l) => {
        for (const e of l.getEntries() as unknown as { value: number; hadRecentInput: boolean }[])
          if (!e.hadRecentInput) (window as unknown as { __cls: number }).__cls += e.value;
      }).observe({ type: "layout-shift", buffered: true });
    });
    await legendImage(page);
    await openApp(page, "?v=-68,23,3&l=truecolor");
    const img = page.locator("mp-legend img").first();
    await expandLegend(page);
    await expect(img).toBeVisible();
    await expect.poll(() => img.evaluate((i: HTMLImageElement) => i.complete)).toBe(true);
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => (window as unknown as { __cls: number }).__cls)).toBeLessThan(0.02);
    expect(await img.getAttribute("loading")).toBeNull();
  });

  test("a layer with a legend image in its config shows it with a text alternative", async ({ page }) => {
    await legendImage(page);
    await openApp(page, "?v=-68,23,3&l=truecolor");
    const img = (await expandLegend(page)).locator("figure img");
    await expect(img).toHaveAttribute("src", "https://legend.test/scale.png");
    await expect(img).toHaveAttribute("alt", "Colour scale for True color, daily (VIIRS)");
  });

  test("removing a layer works and the legend has no axe violations", async ({ page }) => {
    const legend = await twoLayers(page);
    const r = await new AxeBuilder({ page }).include([["mp-app", "mp-legend"]]).analyze();
    expect(r.violations).toEqual([]);
    await legend.getByRole("button", { name: /^Remove Sea level anomaly/ }).click();
    expect((await state(page)).layers.map((l) => l.uid)).toEqual(["u-a"]);
    await expect(legend.getByRole("button", { name: "SST 1 km", exact: true })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
  });

  test("fits the phone viewport with 44px targets", async ({ page, isMobile }) => {
    test.skip(!isMobile, "phone only");
    const legend = await twoLayers(page);
    const vw = page.viewportSize()!.width;
    const box = (await legend.locator("section").boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(vw);
    const name = (await legend.locator("button.name").first().boundingBox())!;
    expect(name.height).toBeGreaterThanOrEqual(44);
  });

  for (const scheme of ["light", "dark"] as const) {
    test(`screenshot ${scheme}`, async ({ page }, info) => {
      await page.setViewportSize(
        info.project.name === "phone" ? { width: 390, height: 844 } : { width: 1440, height: 900 },
      );
      await page.emulateMedia({ colorScheme: scheme });
      await twoLayers(page);
      await page.screenshot({
        path: info.outputPath(`legend-${info.project.name}-${scheme}.png`),
      });
    });
  }
});
