// Which version of the look a portal shows: what the system asks for, unless its user chose one in Help.
import { expect, test, type Page } from "@playwright/test";
import { openApp } from "./helpers";

const portal = (page: Page) => page.locator(".mp-portal");
const setting = (page: Page, name: string) =>
  page.locator("mp-display-settings").getByLabel(name, { exact: true });
const openHelp = (page: Page) => page.getByRole("button", { name: "Help", exact: true }).click();
/** How the drawer is painted: blurred or not, and its colour. */
const drawer = (page: Page) =>
  page.locator("mp-app .drawer").evaluate((el) => {
    const { backdropFilter, backgroundColor } = getComputedStyle(el, "::before");
    return { blurred: backdropFilter !== "none", background: backgroundColor };
  });
/** What the system asks for. Playwright has no words for the first one, the browser has. */
async function system(page: Page, wishes: Record<string, string>) {
  const cdp = await page.context().newCDPSession(page);
  const features = ["prefers-reduced-transparency", "prefers-contrast", "prefers-reduced-motion"].map(
    (name) => ({
      name,
      value: wishes[name] ?? "no-preference",
    }),
  );
  await cdp.send("Emulation.setEmulatedMedia", { features });
}

test("follows the system: less transparency, more contrast, less movement", async ({ page }) => {
  await openApp(page);
  await expect(portal(page)).toHaveAttribute("data-surface", "glass");
  await expect(portal(page)).toHaveAttribute("data-motion", "full");
  await system(page, { "prefers-reduced-transparency": "reduce" });
  await expect(portal(page)).toHaveAttribute("data-surface", "solid");
  await system(page, { "prefers-contrast": "more", "prefers-reduced-motion": "reduce" });
  await expect(portal(page)).toHaveAttribute("data-surface", "contrast");
  await expect(portal(page)).toHaveAttribute("data-motion", "still");
  await system(page, {});
  await expect(portal(page)).toHaveAttribute("data-surface", "glass");
});

test("a choice in Help wins, is kept, and can be given back to the system", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await openApp(page);
  await openHelp(page);
  for (const name of ["Colours", "Panels", "Movement"])
    await expect(setting(page, name)).toHaveValue("system");
  const before = await drawer(page);
  expect(before.blurred).toBe(true);

  await setting(page, "Colours").selectOption("Dark");
  await setting(page, "Panels").selectOption("Solid");
  await setting(page, "Movement").selectOption("Off");
  await expect(portal(page)).toHaveAttribute("data-theme", "dark");
  await expect(portal(page)).toHaveAttribute("data-motion", "still");
  const solid = await drawer(page);
  expect(solid.blurred).toBe(false);
  expect(solid.background).not.toBe(before.background);
  expect(solid.background).toMatch(/^rgb\(/); // nothing of the map shows through
  expect(page.url()).not.toMatch(/dark|solid|still/); // a taste, not part of the map that is shared

  await page.reload();
  await expect(portal(page)).toHaveAttribute("data-surface", "solid");
  await expect(portal(page)).toHaveAttribute("data-theme", "dark");

  if (!(await setting(page, "Colours").isVisible())) await openHelp(page);
  for (const name of ["Colours", "Panels", "Movement"])
    await setting(page, name).selectOption("Follow my system");
  await expect(portal(page)).toHaveAttribute("data-surface", "glass");
  await expect(portal(page)).not.toHaveAttribute("data-theme", "dark");
});

test("a still portal jumps where another glides", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openApp(page, "?v=-68,23,3");
  // Press and read in one go: a zoom that glides has only just left.
  const { zoom, moving } = await page.evaluate(() => {
    const view = (
      window as unknown as { __mp: { map: { map: import("ol/Map").default } } }
    ).__mp.map.map.getView();
    document.querySelector<HTMLElement>(".ol-zoom-in")!.click();
    return { zoom: view.getZoom(), moving: view.getAnimating() };
  });
  expect({ zoom, moving }).toEqual({ zoom: 4, moving: false });
});
