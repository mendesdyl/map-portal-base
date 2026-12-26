import { expect, test, type Page } from "@playwright/test";
import { openApp } from "./helpers";

type Box = { x: number; y: number; width: number; height: number };

const railBox = (page: Page) => page.locator(".groups").boundingBox() as Promise<Box>;
const within = (inner: Box, outer: Box) =>
  inner.x >= outer.x - 0.5 &&
  inner.x + inner.width <= outer.x + outer.width + 0.5 &&
  inner.y >= outer.y - 0.5 &&
  inner.y + inner.height <= outer.y + outer.height + 0.5;
const overlap = (a: Box, b: Box) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/** Every control of the rail: the panel buttons, then Full map. */
const railButtons = (page: Page) => page.locator(".group button.icon-btn");

test.describe("phone rail: every button is reachable at 320 to 390 px", () => {
  for (const width of [320, 360, 390]) {
    test.describe(`${width}x640`, () => {
      test.use({ viewport: { width, height: 640 } });

      test("a chevron cues hidden buttons and taps bring each one into reach", async ({ page, isMobile }) => {
        test.skip(isMobile, "viewport is set by this test");
        await openApp(page);
        const more = page.locator('[data-rail-more="end"]');
        const n = await railButtons(page).count();
        expect(n).toBeGreaterThanOrEqual(8);
        for (let i = 0; i < n; i++) {
          const b = railButtons(page).nth(i);
          // Tap the end chevron (the visible cue) until the button is in the open part of the rail.
          for (let k = 0; k < 6; k++) {
            const box = (await b.boundingBox()) as Box;
            const rail = await railBox(page);
            const underChevron = (await more.isVisible()) && overlap(box, (await more.boundingBox()) as Box);
            if (within(box, rail) && !underChevron) break;
            await more.click();
            await page.waitForTimeout(250);
          }
          await b.click({ trial: true }); // fails unless the button is visible, enabled and not covered
        }
        // At the far end the end chevron is gone and the start chevron cues the buttons before it.
        await expect(more).toBeHidden();
        await expect(page.locator('[data-rail-more="start"]')).toBeVisible();
      });

      test("Tab reaches every button and scrolls it into view", async ({ page, isMobile }) => {
        test.skip(isMobile, "viewport is set by this test");
        await openApp(page);
        await page.getByRole("button", { name: "Layers", exact: true }).focus();
        const n = await railButtons(page).count();
        for (let i = 0; i < n; i++) {
          const focused = page.locator(".group button.icon-btn:focus");
          await expect(focused).toHaveCount(1);
          expect(within((await focused.boundingBox()) as Box, await railBox(page))).toBe(true);
          if (i < n - 1) await page.keyboard.press("Tab");
        }
        await expect(page.getByRole("button", { name: "Full map" })).toBeFocused();
      });
    });
  }

  test.describe("wide enough needs no cue", () => {
    test.use({ viewport: { width: 640, height: 640 } });
    test("at 640 px the whole rail fits, so no chevron shows", async ({ page, isMobile }) => {
      test.skip(isMobile, "viewport is set by this test");
      await openApp(page);
      await expect(page.locator("[data-rail-more]:visible")).toHaveCount(0);
    });
  });
});

const SHORT: [number, number][] = [
  [320, 256],
  [640, 400],
];
for (const [width, height] of SHORT) {
  test.describe(`short viewport ${width}x${height} (400% and 200% zoom)`, () => {
    test.use({ viewport: { width, height } });

    test("the date bar retracts to its pill, overlaps nothing and keeps the saved preference", async ({
      page,
      isMobile,
    }) => {
      test.skip(isMobile, "viewport is set by this test");
      await openApp(page);
      const bar = page.locator("mp-datebar");
      await expect(bar).toHaveAttribute("collapsed", "");
      await expect(bar.getByRole("button", { name: /show date bar/ })).toBeVisible();
      expect(await page.evaluate(() => localStorage.getItem("mp.datebar.collapsed"))).toBeNull();

      // Nothing sits on the rail.
      const rail = (await page.locator(".rail").boundingBox()) as Box;
      for (const sel of ["mp-datebar", "mp-legend", "mp-readout", "mp-attribution"]) {
        const el = page.locator(sel);
        if (!(await el.isVisible())) continue;
        const b = (await el.boundingBox()) as Box;
        expect(overlap(rail, b), `${sel} overlaps the rail`).toBe(false);
      }
      // The rail's buttons can be used.
      await page.getByRole("button", { name: "Active layers", exact: false }).first().click();
      const section = page.locator("mp-active-section").getByRole("button", { name: /^On the map/ });
      await expect(section).toHaveAttribute("aria-expanded", "true");
      // In the lowest portals the panel has the place of the rail; the rail and the focus are back when it closes.
      await page.keyboard.press("Escape");
      await expect(page.getByRole("button", { name: "Active layers", exact: false }).first()).toBeFocused();
    });

    test("opening the bar is for this visit only", async ({ page, isMobile }) => {
      test.skip(isMobile, "viewport is set by this test");
      await openApp(page);
      await page
        .locator("mp-datebar")
        .getByRole("button", { name: /show date bar/ })
        .click();
      await expect(page.locator("mp-datebar")).not.toHaveAttribute("collapsed", "");
      await page.locator("mp-datebar").getByRole("button", { name: "Hide date bar" }).click();
      await expect(page.locator("mp-datebar")).toHaveAttribute("collapsed", "");
      expect(await page.evaluate(() => localStorage.getItem("mp.datebar.collapsed"))).toBeNull();
    });

    test("growing the window opens the bar again", async ({ page, isMobile }) => {
      test.skip(isMobile, "viewport is set by this test");
      await openApp(page);
      await expect(page.locator("mp-datebar")).toHaveAttribute("collapsed", "");
      await page.setViewportSize({ width, height: 800 });
      await expect(page.locator("mp-datebar")).not.toHaveAttribute("collapsed", "");
    });
  });
}

test("a tall viewport keeps the date bar open", async ({ page, isMobile }) => {
  test.skip(isMobile, "desktop project");
  await openApp(page);
  await expect(page.locator("mp-datebar")).not.toHaveAttribute("collapsed", "");
});
