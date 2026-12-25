// WCAG 2.1 AA, measured on the pixels that are drawn: every line of text and every icon of every surface, over a black,
// a white and a busy map, light and dark, with the base's accent and with a warm one.
import { expect, test, type Page } from "@playwright/test";
import { marks, strip } from "./page";
import { inkContrast, readPng, type Box } from "./pixels";
import {
  backdrops,
  LOOKS,
  openView,
  REPORT,
  setBackdrop,
  setMode,
  VIEWS,
  type Look,
  type Surface,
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

const looks = Object.keys(LOOKS) as Look[];
const themes = ["light", "dark"] as const;

for (const [name, view] of Object.entries(VIEWS))
  for (const theme of themes)
    for (const look of looks)
      test(`text and icons: ${name}, ${theme}, ${look} accent`, async ({ page }) => {
        await openView(page, { ...view, look });
        const low: string[] = [];
        const least: Record<string, number> = {};
        // What is solid looks the same over every map, and its colours are the same for every accent but the accent's.
        const modes: Surface[] = look === "warm" ? ["glass", "solid", "contrast"] : ["glass"];
        for (const surface of modes) {
          await setMode(page, theme, surface);
          for (const backdrop of surface === "glass" ? backdrops : (["busy"] as const)) {
            await setBackdrop(page, backdrop);
            const found = await measure(page);
            expect(found.length, "lines of text and icons measured").toBeGreaterThan(5);
            const where = `${surface} over ${backdrop}`;
            for (const f of found)
              if (f.contrast < f.least)
                low.push(`${f.contrast.toFixed(2)} of ${f.least}: ${f.name} (${where})`);
            for (const need of [4.5, 3]) {
              const values = found.filter((f) => f.least === need).map((f) => f.contrast);
              if (values.length)
                least[`${where}, ${need === 3 ? "icons" : "text"}`] = Number(Math.min(...values).toFixed(2));
            }
          }
        }
        await test.info().attach("least contrast", {
          body: JSON.stringify(least, null, 2),
          contentType: "application/json",
        });
        if (process.env.CONTRAST_LOG) console.log(`LEAST ${name} ${theme} ${look} ${JSON.stringify(least)}`);
        expect(low).toEqual([]);
      });
