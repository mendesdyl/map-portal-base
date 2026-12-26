import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { openApp } from "./helpers";

const FRESH = { cookies: [], origins: [] };
const dialog = (page: Page) => page.locator("mp-tour").getByRole("dialog");

async function serious(page: Page) {
  const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  return r.violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`);
}

/** Start the tour from the Help panel's button. */
async function startFromHelp(page: Page) {
  await page.getByRole("button", { name: "Help", exact: true }).click();
  await page.getByRole("button", { name: "Take the tour" }).click();
  await expect(dialog(page)).toBeVisible();
}

/** Text of the focused element, looking through nested shadow roots. */
const deepFocusText = (page: Page) =>
  page.evaluate(() => {
    let el: Element | null = document.activeElement;
    while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
    return el?.textContent ?? "";
  });

const stepOf = async (page: Page) => (await dialog(page).locator(".count").innerText()).trim();

test.describe("guided tour", () => {
  test("runs end to end with the keyboard alone, then returns focus to the Help button", async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, "keyboard flow is the desktop project");
    await openApp(page);
    await page.keyboard.press("?"); // opens Help and moves focus into it
    // Its code comes first: a Tab before that would walk through the icons.
    await expect(page.locator("mp-app .drawer:focus-within")).toHaveCount(1);
    for (let i = 0; i < 6; i++) {
      if ((await deepFocusText(page)).includes("Take the tour")) break;
      await page.keyboard.press("Tab");
    }
    await page.keyboard.press("Enter");
    await expect(dialog(page)).toBeVisible();
    await expect(dialog(page)).toHaveAccessibleName("Layers");
    // Focus is on Next, so Enter alone walks the whole tour.
    await expect(dialog(page).getByRole("button", { name: "Next" })).toBeFocused();
    const titles: string[] = [];
    const first = Number((await stepOf(page)).split(" of ")[1]);
    expect(first).toBeGreaterThan(10);
    // Steps whose target turns out to be missing are dropped on the way, so the total can shrink.
    for (let i = 0; i < first && (await dialog(page).count()); i++) {
      const [n, m] = (await stepOf(page)).split(" of ").map(Number) as [number, number];
      expect(n).toBe(i + 1);
      expect(m).toBeLessThanOrEqual(first);
      titles.push(await dialog(page).getByRole("heading").innerText());
      // The popover is on screen.
      const pop = (await dialog(page).boundingBox())!;
      const vp = page.viewportSize()!;
      expect(pop.x).toBeGreaterThanOrEqual(0);
      expect(pop.y).toBeGreaterThanOrEqual(0);
      expect(pop.x + pop.width).toBeLessThanOrEqual(vp.width);
      expect(pop.y + pop.height).toBeLessThanOrEqual(vp.height);
      await page.keyboard.press("Enter");
      // Wait for the next step (or the end) so a keypress never lands mid-transition.
      await expect(async () => {
        if (!(await dialog(page).count())) return;
        expect(await stepOf(page)).not.toBe(`${n} of ${m}`);
        await expect(dialog(page).locator("button.next")).toBeFocused({ timeout: 500 });
      }).toPass();
    }
    await expect(dialog(page)).toHaveCount(0);
    expect(titles).toEqual(
      expect.arrayContaining([
        "Layers",
        "Active layers",
        "On the map",
        "The layer list",
        "Date",
        "Today",
        "From date",
        "Legend",
        "Help",
      ]),
    );
    // Back where it started: the Take the tour button in the restored Help panel.
    await expect(page.getByRole("button", { name: "Take the tour" })).toBeFocused();
  });

  test("the On the map step opens the Layers panel with the section expanded and highlights it", async ({
    page,
  }) => {
    await openApp(page, "?l=sst-mur");
    await startFromHelp(page);
    const heading = dialog(page).getByRole("heading");
    for (let i = 0; i < 4 && (await heading.innerText()) !== "On the map"; i++) {
      await dialog(page).locator("button.next").click();
      await page.waitForTimeout(100);
    }
    await expect(heading).toHaveText("On the map");
    await expect(page.locator("mp-active-section button.toggle")).toHaveAttribute("aria-expanded", "true");
    await expect(page.locator("mp-active-section")).toBeVisible();
  });

  test("Back goes to the previous step, and Esc ends the tour without closing anything else", async ({
    page,
  }) => {
    await openApp(page);
    await startFromHelp(page);
    await dialog(page).getByRole("button", { name: "Next" }).click();
    expect(await stepOf(page)).toMatch(/^2 of /);
    await dialog(page).getByRole("button", { name: "Back" }).click();
    expect(await stepOf(page)).toMatch(/^1 of /);
    await expect(dialog(page).getByRole("button", { name: "Back" })).toBeDisabled();
    await page.keyboard.press("Escape");
    await expect(dialog(page)).toHaveCount(0);
    // Help is open again, as it was before the tour.
    await expect(page.getByRole("button", { name: "Take the tour" })).toBeVisible();
  });

  test("Skip tour ends it", async ({ page }) => {
    await openApp(page);
    await startFromHelp(page);
    await dialog(page).getByRole("button", { name: "Skip tour" }).click();
    await expect(dialog(page)).toHaveCount(0);
  });

  test("skips steps whose target is missing or hidden", async ({ page }) => {
    const real = await (await page.request.get("/config/tour.json")).json();
    const ghost = (id: string, target: string[]) => ({ id, title: `Ghost ${id}`, text: "x", target });
    const steps = [
      ghost("none", ["mp-app", "#does-not-exist"]),
      ...real.steps.slice(0, 2),
      ghost("hidden", ["mp-app", "div[hidden], .drawer-pos[hidden]"]),
      ghost("late", ["mp-app", "#nope-either"]),
    ];
    await page.route("**/config/tour.json", (r) => r.fulfill({ json: { ...real, steps } }));
    await openApp(page);
    await startFromHelp(page);
    expect(await stepOf(page)).toBe("1 of 2");
    await expect(dialog(page).getByRole("heading")).toHaveText("Layers");
    await dialog(page).getByRole("button", { name: "Next" }).click();
    await expect(dialog(page).getByRole("heading")).toHaveText("Active layers");
    await expect(dialog(page).getByRole("button", { name: "Done" })).toBeVisible();
  });

  test("a step can open a panel first, and the popover stays on screen", async ({ page }) => {
    await openApp(page);
    await startFromHelp(page);
    const heading = dialog(page).getByRole("heading");
    for (let i = 0; i < 12 && (await heading.innerText()) !== "The layer list"; i++) {
      await dialog(page).locator("button.next").click();
      await page.waitForTimeout(100);
    }
    await expect(heading).toHaveText("The layer list");
    await expect(page.locator("mp-layers-panel")).toBeVisible();
    const spot = (await page.locator("mp-tour .spot").boundingBox())!;
    const pop = (await dialog(page).boundingBox())!;
    const vp = page.viewportSize()!;
    expect(spot.width).toBeGreaterThan(20);
    expect(pop.x).toBeGreaterThanOrEqual(0);
    expect(pop.y).toBeGreaterThanOrEqual(0);
    expect(pop.x + pop.width).toBeLessThanOrEqual(vp.width);
    expect(pop.y + pop.height).toBeLessThanOrEqual(vp.height);
    // The next step opens a group first, then highlights an (i) button.
    await dialog(page).locator("button.next").click();
    await expect(heading).toHaveText("Layer description");
    await expect(page.locator("mp-tour .spot")).toBeVisible();
  });

  test("started from Help it also shows what an open panel hides on a phone", async ({ page }) => {
    await openApp(page);
    await startFromHelp(page);
    const seen: string[] = [];
    const heading = dialog(page).getByRole("heading");
    const next = dialog(page).locator("button.next");
    for (let last = false; !last && seen.length < 25;) {
      await expect(heading).not.toHaveText(seen.at(-1) ?? "");
      seen.push(await heading.innerText());
      last = (await next.innerText()) === "Done";
      if (!last) await next.click();
    }
    for (const step of ["Today", "Cursor position and zoom", "Zoom buttons", "Source line"])
      expect(seen).toContain(step);
  });

  test("fast Enter presses never drop a step or reopen the drawer", async ({ page }) => {
    await openApp(page);
    await startFromHelp(page);
    const heading = dialog(page).getByRole("heading");
    const next = dialog(page).locator("button.next");
    // Go to the step before Date, whose action closes the drawer (and so moves focus to a rail button).
    for (let i = 0; i < 12 && (await heading.innerText()) !== "Layer description"; i++) {
      await next.click();
      await page.waitForTimeout(100);
    }
    await expect(heading).toHaveText("Layer description");
    await expect(next).toBeFocused();
    // Presses with no waits: the first ones land while the Date step is still resolving. Few enough
    // that the tour cannot reach its end, however fast the machine is.
    for (let i = 0; i < 6; i++) await page.keyboard.press("Enter");
    await expect(next).toBeFocused();
    await expect(page.locator('mp-app [data-panel="layers"]')).toHaveAttribute("aria-expanded", "false");
    // The Date step must still be in the tour, with the drawer closed on it.
    let found = false;
    for (let i = 0; i < 25 && !found; i++) {
      const [n] = (await dialog(page).locator(".count").innerText()).split(" of ").map(Number) as [number];
      if ((await heading.innerText()) === "Date") found = true;
      else {
        await dialog(page)
          .getByRole("button", { name: n < 10 ? "Next" : "Back" })
          .click();
        await page.waitForTimeout(150);
      }
    }
    expect(found, "the Date step must still be in the tour").toBe(true);
    await expect(page.locator('mp-app [data-panel="layers"]')).toHaveAttribute("aria-expanded", "false");
    await expect(page.locator("mp-tour .spot")).toBeVisible();
  });

  test("repositions when the window is resized", async ({ page, isMobile }) => {
    test.skip(isMobile);
    await openApp(page);
    await startFromHelp(page);
    await page.setViewportSize({ width: 700, height: 500 });
    await expect(async () => {
      const pop = (await dialog(page).boundingBox())!;
      expect(pop.x + pop.width).toBeLessThanOrEqual(700);
      expect(pop.y + pop.height).toBeLessThanOrEqual(500);
    }).toPass();
  });

  test("has no serious axe violations with the tour open", async ({ page }) => {
    await openApp(page);
    await startFromHelp(page);
    await dialog(page).getByRole("button", { name: "Next" }).click();
    expect(await serious(page)).toEqual([]);
  });

  test("honours reduced motion (no transitions)", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await openApp(page);
    await startFromHelp(page);
    const t = await page.locator("mp-tour .pop").evaluate((el) => getComputedStyle(el).transitionDuration);
    expect(new Set(t.split(", "))).toEqual(new Set(["0s"]));
  });
});

test.describe("first-visit prompt", () => {
  test.use({ storageState: FRESH });

  test("shows once, and never again after it is dismissed", async ({ page }) => {
    await openApp(page);
    const prompt = page.locator("mp-tour-prompt");
    await expect(prompt.getByText("New here? Take a quick tour")).toBeVisible();
    await prompt.getByRole("button", { name: "Dismiss" }).click();
    await expect(prompt.getByText("New here? Take a quick tour")).toHaveCount(0);
    await page.reload();
    await page.waitForFunction(() => Boolean((window as unknown as { __mp?: unknown }).__mp));
    // Tour seen and no notice: the banner module is not loaded at all.
    await expect(page.locator("mp-notices")).toHaveCount(0);
    await expect(prompt.getByText("New here? Take a quick tour")).toHaveCount(0);
  });

  test("starting the tour from it uses it up too", async ({ page }) => {
    await openApp(page);
    await page.locator("mp-tour-prompt").getByRole("button", { name: "Take the tour" }).click();
    await expect(dialog(page)).toBeVisible();
    await expect(page.locator("mp-tour-prompt").getByText("New here?")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await page.reload();
    await page.waitForFunction(() => Boolean((window as unknown as { __mp?: unknown }).__mp));
    await expect(page.locator("mp-notices")).toHaveCount(0);
    await expect(page.locator("mp-tour-prompt").getByText("New here?")).toHaveCount(0);
  });

  test("does not cover the panel buttons or the readout, and is axe clean", async ({ page }) => {
    await openApp(page);
    const p = (await page.locator("mp-tour-prompt .prompt").boundingBox())!;
    for (const sel of ['mp-app [data-panel="layers"]', "mp-readout .readout"]) {
      const b = (await page.locator(sel).first().boundingBox())!;
      const hit = p.x < b.x + b.width && b.x < p.x + p.width && p.y < b.y + b.height && b.y < p.y + p.height;
      expect(hit, sel).toBe(false);
    }
    expect(await serious(page)).toEqual([]);
  });
});
