import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { editLayer, openApp, prepare, setLayer, state } from "./helpers";

test.describe("layer catalogue", () => {
  test("lists config groups and every layer", async ({ page }) => {
    await openApp(page);
    const rail = page.getByRole("button", { name: "Layers", exact: true });
    if ((await rail.getAttribute("aria-expanded")) !== "true") await rail.click(); // open on load on desktop
    const panel = page.locator("mp-layers-panel");
    const search = panel.getByRole("searchbox");
    await expect(search).toHaveAttribute("placeholder", /^Search \d+ layers$/);
    const total = Number(/\d+/.exec((await search.getAttribute("placeholder")) ?? "")?.[0]);
    for (const group of ["Sea surface temperature", "Imagery", "Places and events", "Reference layers"]) {
      await expect(panel.getByText(group, { exact: true })).toBeVisible();
    }
    await expect(panel.locator("button.pick")).toHaveCount(total);
  });

  test("searches, toggles a layer on and off, and shows it in Active layers and the legend", async ({
    page,
  }) => {
    await openApp(page);
    await page.evaluate(() =>
      (
        window as unknown as { __mp: { store: { update(f: (s: object) => object): void } } }
      ).__mp.store.update((s) => ({ ...s, layers: [], selected: null })),
    );
    await page.keyboard.press("l");
    const panel = page.locator("mp-layers-panel");
    await panel.getByRole("searchbox").fill("daily 1 km");
    await expect(panel.getByRole("status")).toHaveText("1 result");
    await setLayer(panel, "Sea surface temperature, daily 1 km", true);
    expect((await state(page)).layers.map((l) => l.id)).toEqual(["sst-mur"]);
    await page.keyboard.press("Escape"); // the drawer covers the legend on phones
    const legend = page.locator("mp-legend");
    const toggle = legend.getByRole("button", { name: /^Legend/ });
    if ((await toggle.getAttribute("aria-expanded")) === "false") await toggle.click(); // collapsed on phones
    await expect(legend).toContainText("SST 1 km");

    await page.getByRole("button", { name: "Active layers" }).click();
    const active = page.locator("mp-active-section");
    await expect(active.getByRole("listitem")).toHaveCount(1);
    await active.getByLabel("Opacity").fill("40");
    await expect(active.locator("output")).toHaveText("40%");

    // Focus is in the opacity slider, where single-key shortcuts are ignored; use the rail.
    await page.getByRole("button", { name: "Layers", exact: true }).click();
    await setLayer(panel, "Sea surface temperature, daily 1 km", false);
    expect((await state(page)).layers).toEqual([]);
  });

  test("marks unavailable layers and disables them", async ({ page }) => {
    // No layer of the demo is "unavailable"; flip one so the status path stays covered.
    await prepare(page);
    await editLayer(page, "reference", "time-zones", (l) => {
      l.status = "unavailable";
      l.statusNote = "Service gone (test)";
    });
    await openApp(page);
    await page.keyboard.press("l");
    const panel = page.locator("mp-layers-panel");
    await panel.getByRole("searchbox").fill("time zones");
    const pick = panel.getByRole("button", { name: /^Show Time zones on map$/ });
    await expect(pick).toBeDisabled();
    await expect(pick).toHaveAttribute("title", "Service gone (test)");
  });

  test("a layer in the address that nothing here can draw says so on the page", async ({ page }) => {
    await prepare(page);
    await editLayer(page, "reference", "time-zones", (l) => {
      l["source"] = { type: "unheard-of" };
    });
    await openApp(page, "?l=time-zones");
    // Said while the portal started, before the element that shows messages was there.
    await expect(page.locator("mp-status")).toContainText('Time zones: no renderer for "unheard-of" yet');
  });

  test("layer drawer has no serious accessibility violations with the full tree open", async ({ page }) => {
    await openApp(page);
    await page.keyboard.press("l");
    await page.locator("mp-layers-panel summary").first().click();
    const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
    expect(
      r.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => v.id),
    ).toEqual([]);
  });
});
