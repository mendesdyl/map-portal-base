import { expect, test, type Page } from "@playwright/test";
import { openApp } from "./helpers";

/** Names of the JS files the page has fetched so far (without the content hash). */
const loaded = (page: Page) =>
  page.evaluate(() =>
    performance
      .getEntriesByType("resource")
      .map((e) => e.name)
      .filter((n) => /\/assets\/.*\.js$/.test(n))
      .map((n) => (n.split("/").pop() ?? "").replace(/-[\w-]{8}\.js$/, "")),
  );

const PANELS = [
  { name: "Toolkit", chunk: "mp-toolkit-panel", tag: "mp-toolkit-panel" },
  { name: "Download cart", chunk: "mp-cart-panel", tag: "mp-cart-panel" },
  { name: "My data", chunk: "mp-userdata-panel", tag: "mp-userdata-panel" },
  { name: "Help", chunk: "mp-help-panel", tag: "mp-help-panel" },
];

test.describe("code splitting", () => {
  test("first load fetches no lazy panel, tour, notices or KML code", async ({ page }) => {
    await openApp(page);
    const files = await loaded(page);
    for (const f of [
      ...PANELS.map((p) => p.chunk),
      "mp-tour",
      "mp-notices",
      "vectorParse",
      "purify",
      "mp-float-window",
      "mp-palette-window",
    ])
      expect(files, f).not.toContain(f);
  });

  for (const p of PANELS) {
    test(`${p.name} opens on the first click and takes focus`, async ({ page }) => {
      await openApp(page);
      await page.getByRole("button", { name: new RegExp(`^${p.name}`) }).click();
      await expect(page.locator(p.tag)).toBeVisible();
      expect(await loaded(page)).toContain(p.chunk);
      // Focus moved into the drawer (its title or the panel), not left on the rail.
      await expect
        .poll(() =>
          page.evaluate(() => {
            let el: Element | null = document.activeElement;
            while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
            return el?.closest?.("[data-panel]") ? "rail" : "elsewhere";
          }),
        )
        .toBe("elsewhere");
    });
  }

  test("the keyboard shortcut opens a lazy panel", async ({ page, isMobile }) => {
    test.skip(isMobile, "no hardware keyboard shortcuts on the phone project");
    await openApp(page);
    await page.keyboard.press("t");
    await expect(page.locator("mp-toolkit-panel")).toBeVisible();
  });

  test("hovering a rail button prefetches its code", async ({ page, isMobile }) => {
    test.skip(isMobile, "no hover on touch");
    await openApp(page);
    await page.getByRole("button", { name: "My data" }).hover();
    await expect.poll(() => loaded(page)).toContain("mp-userdata-panel");
  });
});
