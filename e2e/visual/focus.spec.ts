// Focus rings, measured on the pixels that are drawn (WCAG 2.1 AA, 1.4.11: 3:1), and axe on every view in every mode.
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { strip } from "./page";
import { readPng, ringContrast } from "./pixels";
import {
  backdrops,
  openScene,
  openView,
  REPORT,
  setBackdrop,
  setMode,
  VIEWS,
  WINDOW,
  type Surface,
} from "./scenes";

const SCALE = 2;
test.use(REPORT);
test.describe.configure({ mode: "parallel", retries: 0 }); // fixed pixels: a second try could only hide something

test.describe("focus rings", () => {
  test.use({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: SCALE });

  // One control of each kind on each kind of surface; the map's ring lies straight on the map.
  const VIEW = VIEWS["layers"]!;
  const CONTROLS = [
    ".mp-map",
    ".ol-zoom button",
    "mp-app .rail-btn",
    "mp-app .drawer header button",
    "mp-layers-panel input",
    "mp-active-section button",
    "mp-notices a",
    "mp-tour-prompt button",
    "mp-status button",
    "mp-map-tools button",
    "mp-datebar input",
    "mp-datebar .today",
    'mp-datebar .strip button[aria-pressed="true"], mp-datebar .strip [aria-current]',
    "mp-legend button",
    "mp-attribution button",
  ];
  const STATES = [...backdrops.map((b) => ["glass", b] as const), ["contrast", "busy"] as const];
  for (const theme of ["light", "dark"] as const)
    for (const [surface, backdrop] of STATES)
      test(`stand out in ${theme}, ${surface} over ${backdrop}`, async ({ page }) => {
        await openView(page, { ...VIEW, look: "orange" });
        await setMode(page, theme, surface);
        await setBackdrop(page, backdrop);
        await page.keyboard.press("Tab"); // from here on the focus counts as the keyboard's
        const low: string[] = [];
        for (const selector of CONTROLS) {
          const el = page.locator(selector).first();
          await el.focus();
          const box = (await el.boundingBox())!;
          const x = Math.max(0, Math.floor(box.x - 6));
          const y = Math.max(0, Math.floor(box.y - 6));
          const width = Math.min(1280, Math.ceil(box.x + box.width + 6)) - x;
          const height = Math.min(800, Math.ceil(box.y + box.height + 6)) - y;
          const clip = { x, y, width, height };
          const on = readPng(await page.screenshot({ clip }));
          // The same control, still focused: a date field also marks its month, which is no ring.
          await strip(page, "rings");
          const off = readPng(await page.screenshot({ clip }));
          await strip(page, "");
          const contrast = ringContrast(on, off, { ...clip, x: 0, y: 0 }, SCALE);
          if (contrast === null || contrast < 3)
            low.push(`${contrast?.toFixed(2) ?? "no ring"}: ${selector}`);
        }
        expect(low).toEqual([]);
      });
});

test.describe("axe", () => {
  test.use({ viewport: { width: 1280, height: 800 } });
  const MODES: ["light" | "dark", Surface][] = [
    ["light", "glass"],
    ["dark", "glass"],
    ["light", "solid"],
    ["dark", "solid"],
    ["light", "contrast"],
    ["dark", "contrast"],
  ];
  for (const [name, view] of Object.entries(VIEWS))
    test(`${name} in every mode`, async ({ page }) => {
      await openView(page, view);
      const bad: string[] = [];
      for (const [theme, surface] of MODES) {
        await setMode(page, theme, surface);
        const { violations } = await new AxeBuilder({ page })
          .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
          .analyze();
        for (const v of violations)
          bad.push(`${theme} ${surface}: ${v.id} at ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`);
      }
      expect(bad).toEqual([]);
    });
});

test.describe("the system's own colours (forced-colors)", () => {
  test("every surface has an edge, and nothing is blurred", async ({ page }) => {
    await page.emulateMedia({ forcedColors: "active" });
    await openView(page, VIEWS["layers"]!);
    await expect(page.locator(".mp-portal")).toHaveAttribute("data-surface", "contrast");
    for (const surface of [
      "mp-app .drawer",
      "mp-datebar .bar",
      "mp-legend .legend",
      "mp-map-tools .tools",
      "mp-status .msg",
      "mp-notices .card",
      ".ol-zoom",
    ]) {
      const look = await page
        .locator(surface)
        .first()
        .evaluate((el) => {
          const own = getComputedStyle(el);
          const s =
            own.borderTopStyle === "none" || own.borderTopWidth === "0px"
              ? getComputedStyle(el, "::before")
              : own;
          return [s.borderTopStyle, parseFloat(s.borderTopWidth) >= 1, s.backdropFilter];
        });
      expect(look, surface).toEqual(["solid", true, "none"]);
    }
  });

  test("a list to choose from has its arrow, and the selected day stands out", async ({ page }) => {
    await page.emulateMedia({ forcedColors: "active" });
    await openScene(page, WINDOW);
    await WINDOW.show(page);
    const lists = page.locator("mp-datebar select:enabled");
    expect(await lists.count()).toBeGreaterThan(0);
    for (const list of await lists.all()) await expect(list).toHaveCSS("appearance", "auto");
    const colour = (day: string) =>
      page
        .locator(`mp-datebar .day${day}`)
        .first()
        .evaluate((e) => getComputedStyle(e).backgroundColor);
    expect(await colour(".sel")).not.toBe(await colour(":not(.sel)"));
  });
});

test("a panel that has the focus keeps its shape", async ({ page }) => {
  await openView(page, VIEWS["popup"]!);
  const popup = page.locator("mp-point-popup .popup");
  await popup.focus();
  await expect(popup).toHaveCSS("border-radius", "22px");
});
