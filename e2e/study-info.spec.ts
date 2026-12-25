import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { editLayer, openApp, prepare, state } from "./helpers";
import { makePng } from "./png";

const tile = makePng(120, () => [30, 90, 160, 255]);
const ID = "sst-mur";
const TITLE = "Sea surface temperature, daily 1 km";

async function openActive(page: Page) {
  const rail = page.getByRole("button", { name: "Active layers" });
  if ((await rail.getAttribute("aria-expanded")) !== "true") await rail.click();
  return page.locator("mp-active-section");
}

/** Layer uids ordered by map z-index, top first. */
async function drawOrder(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const { map } = (window as unknown as { __mp: { map: { map: import("ol/Map").default } } }).__mp.map;
    return map
      .getAllLayers()
      .filter((l) => l.get("uid"))
      .sort((a, b) => (b.getZIndex() ?? 0) - (a.getZIndex() ?? 0))
      .map((l) => l.get("uid") as string);
  });
}

test.describe("study layers", () => {
  test("star pins a clone at the current date; it shows in the list and the URL", async ({ page }) => {
    await openApp(page, `?l=${ID}&d=2026-12-10`);
    const panel = await openActive(page);
    await panel.getByRole("button", { name: `Add to study layers: ${TITLE}` }).click();
    const s = await state(page);
    expect(s.layers).toHaveLength(2);
    expect(s.layers.map((l) => l.id)).toEqual([ID, ID]);
    await expect(panel.getByRole("listitem")).toHaveCount(2);
    await expect(panel.locator(".badge")).toHaveText("2026-12-10");
    await expect.poll(() => page.url()).toContain(`${ID}:d=2026-12-10`);
    // A second click on the same pin does not duplicate it.
    await panel
      .getByRole("button", { name: `Add to study layers: ${TITLE}` })
      .first()
      .click();
    expect((await state(page)).layers).toHaveLength(2);
    // The pinned instance loads from the URL.
    await page.reload();
    await page.waitForFunction(() => Boolean((window as unknown as { __mp?: unknown }).__mp));
    expect((await state(page)).layers).toHaveLength(2);
  });

  test("keyboard and drag reorder change draw order and the URL", async ({ page }) => {
    await openApp(page, `?l=${ID}&l=level:d=2026-12-01&d=2026-12-10`);
    const panel = await openActive(page);
    const before = (await state(page)).layers.map((l) => l.id);
    expect(before.length).toBe(2);
    const order0 = await drawOrder(page);
    expect(order0[0]).toBe((await state(page)).layers[1]!.uid);

    // Alt+ArrowDown on the top row's handle moves it down.
    const handle = panel.locator("[data-handle]").first();
    await handle.focus();
    await page.keyboard.press("Alt+ArrowDown");
    expect((await state(page)).layers.map((l) => l.id)).toEqual([before[1], before[0]]);
    expect((await drawOrder(page))[0]).toBe(order0[1]);
    await expect.poll(() => page.url()).toMatch(new RegExp(`l=${before[1]}.*l=${before[0]}`));
    await expect(panel.locator("[data-handle]").nth(1)).toBeFocused();

    // Dragging the second row's handle above the first restores the original order.
    const h2 = await panel.locator("[data-handle]").nth(1).boundingBox();
    const top = await panel.getByRole("listitem").first().boundingBox();
    await page.mouse.move(h2!.x + h2!.width / 2, h2!.y + h2!.height / 2);
    await page.mouse.down();
    await page.mouse.move(h2!.x + h2!.width / 2, top!.y + 4, { steps: 6 });
    await page.mouse.up();
    expect((await state(page)).layers.map((l) => l.id)).toEqual(before);
    expect(await drawOrder(page)).toEqual(order0);
  });
});

test.describe("info dialog", () => {
  test("opens with product fields, traps focus, closes with Esc and fits the screen", async ({ page }) => {
    await prepare(page);
    await editLayer(page, "gridded", ID, (layer) => {
      layer.info = {
        url: "https://docs.example/product",
        metadataUrl: "https://docs.example/iso.xml",
        coverageUrl: "https://docs.example/coverage",
        sampleImage: "https://docs.example/sample.png",
      };
    });
    await page.route("https://docs.example/sample.png", (r) =>
      r.fulfill({ status: 200, contentType: "image/png", body: tile }),
    );
    await openApp(page, `?l=${ID}`);
    const panel = await openActive(page);
    const trigger = panel.getByRole("button", { name: `Layer description: ${TITLE}` });
    await trigger.click();
    const dialog = page.getByRole("dialog", { name: TITLE });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText("Time step")).toBeVisible();
    await expect(dialog.getByRole("link", { name: /Product page/ })).toHaveAttribute("href", /^https:/);
    await expect(dialog.getByRole("link", { name: /Metadata/ })).toBeVisible();
    await expect(dialog.getByRole("link", { name: /Coverage/ })).toBeVisible();
    await expect(dialog.getByRole("img", { name: /Sample image/ })).toHaveAttribute("src", /^https:/);
    await expect(dialog.getByRole("img")).not.toHaveAttribute("crossorigin", /.*/);
    // Focus stays inside the dialog while Tab cycles.
    for (let i = 0; i < 3; i++) {
      await page.keyboard.press("Tab");
      expect(
        await page.evaluate(() => document.activeElement === document.querySelector("mp-info-dialog")),
      ).toBe(true);
    }
    const box = (await page.locator("mp-info-dialog dialog").boundingBox())!;
    const vp = page.viewportSize()!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(vp.width);
    expect(box.y + box.height).toBeLessThanOrEqual(vp.height);
    const axe = await new AxeBuilder({ page }).include("mp-info-dialog").analyze();
    expect(axe.violations).toEqual([]);
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(trigger).toBeFocused();
  });
});
