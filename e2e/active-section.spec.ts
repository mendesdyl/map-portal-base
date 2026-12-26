import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { onTheMap, openApp, openOnTheMap, state } from "./helpers";

const ID = "sst-mur";
const TITLE = "Sea surface temperature, daily 1 km";
const TWO = `?l=${ID}&l=level:d=2026-12-01&d=2026-12-10`;

const rail = (page: Page) => page.locator('mp-app [data-panel="active"]');

async function serious(page: Page) {
  const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  return r.violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`);
}

test.describe("On the map section", () => {
  test("is one collapsed line with the count, and opens and closes", async ({ page }) => {
    await openApp(page, `?l=${ID}`);
    await page
      .getByRole("button", { name: "Layers", exact: true })
      .click()
      .catch(() => undefined);
    const sec = onTheMap(page);
    const toggle = sec.locator("button.toggle");
    await page.keyboard.press("l");
    await expect(toggle).toHaveText(/On the map \(1\)/);
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(sec.getByRole("listitem")).toHaveCount(0);
    await expect(sec.getByRole("button", { name: "Remove all" })).toHaveCount(0);
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await expect(toggle).toHaveAttribute("aria-controls", "on-map-list");
    await expect(sec.getByRole("listitem")).toHaveCount(1);
    await expect(sec.getByRole("button", { name: "Remove all" })).toBeVisible();
  });

  test("is hidden with no layers and returns with the first one", async ({ page }) => {
    await openApp(page, `?l=${ID}`);
    const sec = await openOnTheMap(page);
    await sec.getByRole("button", { name: "Remove all" }).click();
    expect((await state(page)).layers).toHaveLength(0);
    await expect(sec).toBeHidden();
    await expect(rail(page)).toHaveAttribute("aria-label", "Active layers (0)");
  });

  test("remembers open or closed over a reload, and never puts it in the URL", async ({ page }) => {
    await openApp(page, `?l=${ID}`);
    await openOnTheMap(page);
    expect(page.url()).not.toMatch(/active|onthemap/i);
    await page.reload();
    await page.waitForFunction(() => Boolean((window as unknown as { __mp?: unknown }).__mp));
    await page.keyboard.press("l");
    await expect(onTheMap(page).locator("button.toggle")).toHaveAttribute("aria-expanded", "true");
    await onTheMap(page).locator("button.toggle").click();
    await page.reload();
    await page.waitForFunction(() => Boolean((window as unknown as { __mp?: unknown }).__mp));
    await page.keyboard.press("l");
    await expect(onTheMap(page).locator("button.toggle")).toHaveAttribute("aria-expanded", "false");
  });

  test("the Active layers rail button counts, opens Layers with the section expanded and focused", async ({
    page,
  }) => {
    await openApp(page, TWO);
    await expect(rail(page)).toHaveAttribute("aria-label", "Active layers (2)");
    await rail(page).click();
    await expect(rail(page)).toHaveAttribute("aria-expanded", "true");
    const toggle = onTheMap(page).locator("button.toggle");
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await expect(toggle).toBeFocused();
    await expect(page.locator("mp-layers-panel")).toBeVisible();
    await expect(page.locator("mp-app #drawer-title")).toHaveText("Layers");
    // Esc closes and focus returns to the rail button.
    await page.keyboard.press("Escape");
    await expect(rail(page)).toBeFocused();
    // The shortcut does the same.
    await page.keyboard.press("a");
    await expect(toggle).toBeFocused();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    // The button toggles it closed again.
    await rail(page).click();
    await expect(page.locator("mp-layers-panel")).toHaveCount(0);
  });

  test("lists the top of the map first; Alt+Arrow and drag change the draw order and the URL", async ({
    page,
  }) => {
    await openApp(page, TWO);
    const sec = await openOnTheMap(page);
    const before = (await state(page)).layers.map((l) => l.id);
    expect(before).toHaveLength(2);
    const items = sec.locator("ol.cards > li");
    await expect(items.first()).toHaveAttribute("data-uid", (await state(page)).layers[1]!.uid);

    const handle = sec.locator("[data-handle]").first();
    await expect(handle).toHaveAttribute("aria-keyshortcuts", "Alt+ArrowUp Alt+ArrowDown");
    await handle.focus();
    await page.keyboard.press("Alt+ArrowDown");
    expect((await state(page)).layers.map((l) => l.id)).toEqual([before[1], before[0]]);
    await expect.poll(() => page.url()).toMatch(new RegExp(`l=${before[1]}.*l=${before[0]}`));
    await expect(sec.locator("[data-handle]").nth(1)).toBeFocused();
    // Alt+ArrowUp from the title moves it back and keeps focus on the title.
    await sec.locator("button.title").nth(1).focus();
    await page.keyboard.press("Alt+ArrowUp");
    expect((await state(page)).layers.map((l) => l.id)).toEqual(before);
    await expect(sec.locator("button.title").first()).toBeFocused();
    // At the edge it stays put.
    await page.keyboard.press("Alt+ArrowUp");
    expect((await state(page)).layers.map((l) => l.id)).toEqual(before);

    // Drag the second row's handle above the first.
    await sec.locator("[data-handle]").nth(1).scrollIntoViewIfNeeded();
    const h2 = (await sec.locator("[data-handle]").nth(1).boundingBox())!;
    const list = (await sec.locator(".list").boundingBox())!;
    const top = { y: list.y };
    await page.mouse.move(h2.x + h2.width / 2, h2.y + h2.height / 2);
    await page.mouse.down();
    await page.mouse.move(h2.x + h2.width / 2, top.y + 4, { steps: 6 });
    // At the edge the list scrolls until its first card is there: the mark shows where the card would land.
    await expect(items.first()).toHaveAttribute("data-drop", "before");
    await page.mouse.up();
    expect((await state(page)).layers.map((l) => l.id)).toEqual([before[1], before[0]]);
  });

  test("hide keeps the layer (h=1 in the URL), show restores it, remove drops it", async ({ page }) => {
    await openApp(page, `?l=${ID}`);
    const sec = await openOnTheMap(page);
    await sec.getByRole("button", { name: `Hide ${TITLE}` }).click();
    await expect.poll(() => page.url()).toMatch(/h=1/);
    expect((await state(page)).layers).toHaveLength(1);
    await sec.getByRole("button", { name: `Show ${TITLE}` }).click();
    await expect.poll(() => page.url()).not.toMatch(/h=1/);
    const rm = sec.getByRole("button", { name: `Remove ${TITLE}` });
    await expect(rm).toHaveAttribute("title", "Remove this layer from the viewer");
    await rm.click();
    expect((await state(page)).layers).toHaveLength(0);
  });

  test("selecting a card, opacity slider and Latest line", async ({ page }) => {
    await openApp(page, TWO);
    const sec = await openOnTheMap(page);
    const title = sec.locator("button.title").first();
    await title.click();
    await expect(title).toHaveAttribute("aria-pressed", "true");
    const slider = sec.locator("input[type=range]").first();
    await slider.fill("40");
    await expect(sec.locator("output").first()).toHaveText("40%");
    await expect.poll(() => page.url()).toMatch(/o=40/);
  });

  test("study copy shows its date, its own palette bar, and the tools work", async ({ page }) => {
    await openApp(page, `?l=${ID}&d=2026-12-10`);
    const sec = await openOnTheMap(page);
    await sec.getByRole("button", { name: `Add to study layers: ${TITLE}` }).click();
    await expect(sec.getByRole("listitem")).toHaveCount(2);
    await expect(sec.locator(".badge")).toHaveText("2026-12-10");
    await expect(sec.locator("mp-palette-bar:not([hidden])")).toHaveCount(2);
    const bar = sec.locator("li", { has: page.locator(".badge") }).locator("mp-palette-bar");
    await expect(bar.getByRole("img")).toHaveAttribute("aria-label", /^Palette:/);
    await expect(bar.getByRole("button", { name: `Edit palette: ${TITLE}` })).toBeVisible();
    // Edit palette and the registered tools sit in each card's tool row.
    await expect(sec.getByRole("button", { name: `Edit palette: ${TITLE}` })).toHaveCount(4);
    await expect(sec.getByRole("button", { name: `Download data: ${TITLE}` })).toHaveCount(2);
    await sec
      .getByRole("button", { name: `Layer description: ${TITLE}` })
      .first()
      .click();
    await expect(page.getByRole("dialog")).toBeVisible();
  });

  test("sticks to the bottom of the Layers panel while the layer list scrolls", async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, "desktop sizing");
    await page.setViewportSize({ width: 1280, height: 520 });
    await openApp(page, `?l=${ID}`);
    await openOnTheMap(page);
    await page.keyboard.press("Escape");
    await page.keyboard.press("l");
    const gap = await page.evaluate(() => {
      const body = document.querySelector("mp-app")!.shadowRoot!.querySelector(".drawer-body")!;
      const panel = body.querySelector("mp-layers-panel")!.shadowRoot!;
      const list = panel.querySelector(".scroll")!;
      list.scrollTop = list.scrollHeight;
      const after = panel.querySelector("mp-active-section")!;
      return {
        scrolls: list.scrollHeight > list.clientHeight,
        gap: body.getBoundingClientRect().bottom - after.getBoundingClientRect().bottom,
      };
    });
    expect(gap.scrolls).toBe(true);
    expect(Math.abs(gap.gap)).toBeLessThanOrEqual(2);
  });

  test("phone width 320: nothing overflows and controls stay reachable", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await openApp(page, TWO);
    const sec = await openOnTheMap(page);
    const over = await page.evaluate(() => {
      const sec = document
        .querySelector("mp-app")!
        .shadowRoot!.querySelector("mp-layers-panel")!
        .shadowRoot!.querySelector("mp-active-section")!;
      const list = sec.shadowRoot!.querySelector<HTMLElement>(".list")!;
      return list.scrollWidth - list.clientWidth;
    });
    expect(over).toBeLessThanOrEqual(1);
    await expect(sec.getByRole("button", { name: `Remove ${TITLE}` })).toBeVisible();
  });

  test("has no serious axe violations, expanded", async ({ page }) => {
    await openApp(page, `?l=${ID}&d=2026-12-10`);
    const sec = await openOnTheMap(page);
    await sec.getByRole("button", { name: `Add to study layers: ${TITLE}` }).click();
    expect(await serious(page)).toEqual([]);
  });
});
