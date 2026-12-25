// A picture of every surface in every version of the look, compared with the one in shots/. They are made on Linux with
// one font, because another system draws letters its own way; see e2e/CLAUDE.md for how to make them again.
import { expect, test } from "@playwright/test";
import { backdrops, openView, setBackdrop, setMode, VIEWS } from "./scenes";

test.skip(process.platform !== "linux", "the pictures are made on Linux, where CI compares them");
test.use({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
// What differs shows in the pictures that a failure comes with, and a second try may not hide it.
test.use({ trace: "off" });
test.describe.configure({ mode: "parallel", retries: 0 });

for (const [name, view] of Object.entries(VIEWS))
  for (const theme of ["light", "dark"] as const)
    for (const surface of ["glass", "solid", "contrast"] as const)
      test(`${name}, ${theme}, ${surface}`, async ({ page }) => {
        await openView(page, view);
        await setMode(page, theme, surface);
        await page.locator(".mp-portal").evaluate((el) => {
          el.style.setProperty("--mp-font-family", '"Liberation Sans"');
          el.style.setProperty("--mp-mono", '"Liberation Mono"');
        });
        // What is solid looks the same over every map, and one drawer is enough to see the glass of all of them.
        for (const backdrop of surface === "glass" ? backdrops : (["busy"] as const)) {
          await setBackdrop(page, backdrop);
          for (const [part, selector] of Object.entries(view.surfaces)) {
            if (part === "drawer" && name !== "layers" && backdrop !== "busy") continue;
            await expect
              .soft(page.locator(selector).first())
              .toHaveScreenshot([
                name,
                `${part}-${theme}-${surface}${surface === "glass" ? `-${backdrop}` : ""}.png`,
              ]);
          }
        }
      });
