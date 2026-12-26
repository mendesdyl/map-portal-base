// A picture of every surface in every version of the look, compared with the one in shots/. They are made on Linux with
// one font, because another system draws letters its own way; see e2e/CLAUDE.md for how to make them again.
import { expect, test, type Page } from "@playwright/test";
import { backdrops, openPanel, openScene, openView, setBackdrop, setMode, status, VIEWS } from "./scenes";

test.skip(process.platform !== "linux", "the pictures are made on Linux, where CI compares them");
test.use({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
// What differs shows in the pictures that a failure comes with, and a second try may not hide it.
test.use({ trace: "off" });
test.describe.configure({ mode: "parallel", retries: 0 });

const setFonts = (page: Page) =>
  page.locator(".mp-portal").evaluate((el) => {
    el.style.setProperty("--mp-font-family", '"Liberation Sans"');
    el.style.setProperty("--mp-mono", '"Liberation Mono"');
  });

for (const [name, view] of Object.entries(VIEWS))
  for (const theme of ["light", "dark"] as const)
    for (const surface of ["glass", "solid", "contrast"] as const)
      test(`${name}, ${theme}, ${surface}`, async ({ page }) => {
        await openView(page, view);
        await setMode(page, theme, surface);
        await setFonts(page);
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

// All of a small portal: a phone, a phone on its side, and what 400% zoom leaves of a page of 1280 x 1024.
for (const [width, height] of [
  [390, 740],
  [740, 340],
  [320, 256],
] as const)
  test(`a portal of ${width} x ${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await openScene(page, {
      layers: "&l=sst-mur&l=level&l=cities",
      notices: [
        {
          id: "work",
          severity: "warning",
          title: "Maintenance on Tuesday",
          text: "Some layers may answer slowly.",
          dismissible: true,
        },
      ],
    });
    await setMode(page, "light", "glass");
    await setFonts(page);
    await setBackdrop(page, "busy");
    const shot = (what: string) =>
      expect.soft(page).toHaveScreenshot(["small", `${width}x${height}-${what}.png`]);
    await page.keyboard.press("Escape");
    await page.locator(".mp-map").focus(); // no ring on the button that the focus went back to
    await shot("at-rest");
    await status(page, {
      level: "error",
      text: "World cities: the service did not answer (HTTP 503).",
      action: 1,
    });
    await shot("failure");
    await openPanel(page, "Layers");
    await shot("panel-and-failure");
  });
