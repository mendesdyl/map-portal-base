// WCAG 2.1 AA, measured on the pixels that are drawn: every line of text, icon and slider of every surface, over a black,
// a white and a busy map, light and dark, at rest and pointed at, with the base's accent and with hard ones.
import { expect, test, type Page } from "@playwright/test";
import { hoverAll, marks, strip } from "./page";
import { inkContrast, readPng, ringContrast, type Box } from "./pixels";
import {
  backdrops,
  LOOKS,
  openPanel,
  openScene,
  openView,
  REPORT,
  setBackdrop,
  setLook,
  setMode,
  status,
  VIEWS,
} from "./scenes";

const SCALE = 2;
test.use({
  ...REPORT,
  viewport: { width: 1280, height: 800 },
  deviceScaleFactor: SCALE,
  isMobile: false,
  hasTouch: false,
});
test.describe.configure({ mode: "parallel", retries: 0 }); // fixed pixels: a second try could only hide something

const picture = async (page: Page, clip?: Box) =>
  readPng(await page.screenshot({ animations: "disabled", caret: "initial", ...(clip ? { clip } : {}) }));

interface Finding {
  name: string;
  least: number;
  contrast: number;
}

async function measure(page: Page): Promise<Finding[]> {
  await strip(page, "");
  const all = await marks(page);
  const on = await picture(page);
  await strip(page, "ink");
  const off = await picture(page);
  await strip(page, "");
  return all.flatMap((m) => {
    const contrast = inkContrast(on, off, m, SCALE);
    return contrast === null ? [] : [{ name: m.name, least: m.least, contrast }];
  });
}

const themes = ["light", "dark"] as const;
type Theme = (typeof themes)[number];
/** Text is dark on light glass, so the black map is the hard one there, and the white one for dark glass. */
const HARDEST = { light: "black", dark: "white" } as const;

/** Collects what is too weak over the views of one test, and the least of each kind for the report. */
function collect() {
  const low: string[] = [];
  const least: Record<string, number> = {};
  return {
    async add(page: Page, where: string) {
      const found = await measure(page);
      expect(found.length, "lines of text and icons measured").toBeGreaterThan(5);
      for (const f of found)
        if (f.contrast < f.least) low.push(`${f.contrast.toFixed(2)} of ${f.least}: ${f.name} (${where})`);
      for (const need of [4.5, 3]) {
        const values = found.filter((f) => f.least === need).map((f) => f.contrast);
        if (values.length)
          least[`${where}, ${need === 3 ? "icons" : "text"}`] = Number(Math.min(...values).toFixed(2));
      }
    },
    async done() {
      const body = JSON.stringify(least, null, 2);
      await test.info().attach("least contrast", { body, contentType: "application/json" });
      if (process.env.CONTRAST_LOG) console.log(`LEAST ${test.info().title} ${JSON.stringify(least)}`);
      expect(low).toEqual([]);
    },
  };
}

for (const [name, view] of Object.entries(VIEWS))
  for (const theme of themes) {
    test(`text, icons and sliders: ${name}, ${theme}`, async ({ page }) => {
      await openView(page, view);
      const all = collect();
      await setMode(page, theme, "glass");
      for (const backdrop of backdrops.filter((b) => b !== HARDEST[theme])) {
        await setBackdrop(page, backdrop);
        await all.add(page, `glass over ${backdrop}`);
      }
      await setBackdrop(page, HARDEST[theme]);
      await all.add(page, `glass over ${HARDEST[theme]}`);
      expect(await hoverAll(page), "styles with a hover").toBeGreaterThan(1);
      await all.add(page, `glass over ${HARDEST[theme]}, pointed at`);
      await all.done();
    });

    test(`text, icons and sliders: ${name}, ${theme}, orange on the greyest glass`, async ({ page }) => {
      await openView(page, { ...view, look: "orange" });
      const all = collect();
      await setMode(page, theme, "glass");
      for (const backdrop of backdrops) {
        await setBackdrop(page, backdrop);
        await all.add(page, `glass over ${backdrop}`);
      }
      // What is solid looks the same over every map.
      for (const surface of ["solid", "contrast"] as const) {
        await setMode(page, theme, surface);
        await all.add(page, surface);
      }
      await all.done();
    });
  }

// The surfaces that show an accent: chosen rows and cards, sliders, links, the chosen day, checkboxes.
for (const name of ["layers", "description", "palette", "help"])
  for (const theme of themes)
    test(`every accent on the greyest glass: ${name}, ${theme}`, async ({ page }) => {
      await openView(page, { ...VIEWS[name]!, look: "greyest blue" });
      await setMode(page, theme, "glass");
      await setBackdrop(page, HARDEST[theme]);
      const all = collect();
      for (const look of Object.keys(LOOKS).filter((l) => l !== "base" && l !== "orange")) {
        await setLook(page, look);
        await all.add(page, look);
      }
      await all.done();
    });

/**
 * The greyest that bare glass and a bare veil get, of 255, on the greyest tint: what the shades of an accent are worked
 * out from (BEHIND in src/core/look.ts), and with little to spare for the grey text. When this fails because the tint
 * changed, measure BEHIND again.
 */
const DENSITY: Record<Theme, { glass: number; veil: number }> = {
  light: { glass: 202, veil: 210 },
  dark: { glass: 92, veil: 70 },
};
for (const theme of themes)
  test(`the glass is as dense as it was measured: ${theme}`, async ({ page }) => {
    await openScene(page, { look: "greyest blue" });
    await setMode(page, theme, "glass");
    await setBackdrop(page, HARDEST[theme]);
    await strip(page, "ink");
    const greyest = async (selector: string) => {
      const box = (await page.locator(selector).boundingBox())!;
      const round = box.height / 2; // its ends
      const inner = { x: box.x + round, y: box.y + 3, width: box.width - 2 * round, height: box.height - 6 };
      const { rgb } = await picture(page, inner);
      return theme === "light" ? Math.min(...rgb) : Math.max(...rgb);
    };
    const [glass, veil] = [await greyest("mp-map-tools .tools"), await greyest("mp-readout .readout")];
    expect(Math.abs(glass - DENSITY[theme].glass), `glass: ${glass}`).toBeLessThan(2);
    expect(Math.abs(veil - DENSITY[theme].veil), `veil: ${veil}`).toBeLessThan(2);
  });

test.describe("more messages than fit, and no place for a count of them", () => {
  /** Two failures under an open panel. The first is seen, and part of the second. */
  async function crowd(page: Page) {
    await page.addInitScript(() => localStorage.setItem("mp.tour.v1", "1"));
    await page.setViewportSize({ width: 568, height: 232 });
    await openScene(page, { layers: "&l=sst-mur&l=level&l=cities" });
    await page.keyboard.press("Escape");
    await openPanel(page, "Layers");
    for (const name of ["Lakes", "Ports"])
      await status(page, { level: "error", text: `${name}: could not load`, uid: name, action: 1 });
    await page.mouse.move(1, 1);
    await expect(page.locator("mp-status")).toHaveAttribute("data-sign", "edge");
  }
  /** What a rule for the sign changes on the lower edge of the list, as a contrast. null: nothing. */
  async function without(page: Page, rule: string, measured = inkContrast) {
    const list = page.locator("mp-status .list");
    const { x, y, width, height } = (await list.boundingBox())!;
    const edge = { x, y: y + height - 12, width, height: 12 };
    const on = await picture(page);
    const style = await list.evaluateHandle((el, css) => {
      const added = document.createElement("style");
      added.textContent = `.box::before, .box::after { ${css} !important }`;
      return el.getRootNode().appendChild(added);
    }, rule);
    const off = await picture(page);
    await style.evaluate((el) => (el as Element).remove());
    return measured(on, off, edge, SCALE);
  }

  for (const theme of themes)
    test(`the shade on the edge is seen over every map, ${theme}`, async ({ page }) => {
      await crowd(page);
      for (const surface of ["glass", "solid", "contrast"] as const) {
        await setMode(page, theme, surface);
        for (const backdrop of backdrops) {
          await setBackdrop(page, backdrop);
          const where = `${surface} over ${backdrop}`;
          expect(
            await without(page, "background-image: none"),
            `the shade on its strip, ${where}`,
          ).toBeGreaterThan(3);
          expect(await without(page, "content: none"), `it is drawn, ${where}`).not.toBeNull();
        }
      }
    });

  test("there is a line in the system's own colours", async ({ page }) => {
    await page.emulateMedia({ forcedColors: "active" });
    await crowd(page);
    expect(await without(page, "content: none", ringContrast)).toBeGreaterThan(3);
  });
});
