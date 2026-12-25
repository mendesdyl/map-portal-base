import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { openApp, openFrom, state } from "./helpers";

// Fixed clock: today is 2026-12-14 (UTC), 12:34.
const NOW = "2026-12-14T12:34:00Z";
const days = (page: import("@playwright/test").Page) => page.locator("mp-datebar ol.strip button.day");
const label = (page: import("@playwright/test").Page, i: number) =>
  days(page).nth(i).locator(".visually-hidden");

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: new Date(NOW) });
  await page.route("**/snapshots/latest.json", (r) =>
    r.fulfill({
      json: { generated: NOW, layers: { "geocolor-east": { latest: "2026-12-14", latestTime: "12:10" } } },
    }),
  );
});

test.describe("rolling day strip", () => {
  test("has 5 buttons and ends at today when today is selected", async ({ page }) => {
    await openApp(page, "?l=level&d=2026-12-14");
    await expect(days(page)).toHaveCount(5);
    await expect(label(page, 0)).toHaveText("Thursday, December 10, 2026");
    await expect(label(page, 4)).toHaveText("Monday, December 14, 2026");
    await expect(days(page).last()).toHaveAttribute("aria-current", "date");
  });

  test("centres a past selection and re-centres when a day is clicked", async ({ page }) => {
    await openApp(page, "?l=level&d=2026-12-10");
    await expect(label(page, 0)).toHaveText("Tuesday, December 8, 2026");
    await expect(label(page, 4)).toHaveText("Saturday, December 12, 2026");
    await expect(days(page).nth(2)).toHaveAttribute("aria-current", "date");
    await days(page).first().click();
    expect((await state(page)).when.end).toBe("2026-12-08");
    await expect(label(page, 0)).toHaveText("Sunday, December 6, 2026");
    await expect(label(page, 4)).toHaveText("Thursday, December 10, 2026");
    await expect(days(page).nth(2)).toHaveAttribute("aria-current", "date");
    // Previous / next re-centre too.
    await page.getByRole("button", { name: "Next date" }).click();
    await expect(label(page, 2)).toHaveText("Wednesday, December 9, 2026");
  });

  test("is capped at today near the end", async ({ page }) => {
    await openApp(page, "?l=level&d=2026-12-13");
    await expect(label(page, 0)).toHaveText("Thursday, December 10, 2026");
    await expect(label(page, 4)).toHaveText("Monday, December 14, 2026");
    await expect(days(page).nth(3)).toHaveAttribute("aria-current", "date");
  });

  test("shows on every viewport with touch-sized buttons", async ({ page }) => {
    await openApp(page, "?l=level&d=2026-12-10");
    await expect(days(page)).toHaveCount(5);
    for (let i = 0; i < 5; i++) {
      await expect(days(page).nth(i)).toBeVisible();
      const b = (await days(page).nth(i).boundingBox())!;
      if (page.viewportSize()!.width <= 640) {
        expect(b.width, `day ${i} width`).toBeGreaterThanOrEqual(40);
        expect(b.height, `day ${i} height`).toBeGreaterThanOrEqual(40);
      }
      expect(b.x + b.width).toBeLessThanOrEqual(page.viewportSize()!.width);
    }
  });

  test("on a phone the date bar leaves most of the map visible", async ({ page, isMobile }) => {
    test.skip(!isMobile, "phone project only");
    await openApp(page, "?l=level&d=2026-12-10");
    const bar = (await page.locator("mp-datebar .bar").boundingBox())!;
    expect(bar.height).toBeLessThanOrEqual(180);
    expect(bar.x).toBeGreaterThanOrEqual(0);
    expect(bar.x + bar.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  });

  test("on a phone with no time controls the hide button ends the days row", async ({ page, isMobile }) => {
    test.skip(!isMobile, "phone project only");
    await openApp(page, "?l=level&d=2026-12-10");
    const hide = (await page.locator("mp-datebar .collapse").boundingBox())!;
    const strip = (await page.locator("mp-datebar ol.strip").boundingBox())!;
    // Same row: their vertical centres line up, and the button sits after the days.
    expect(Math.abs(hide.y + hide.height / 2 - (strip.y + strip.height / 2))).toBeLessThanOrEqual(4);
    expect(hide.x).toBeGreaterThanOrEqual(strip.x + strip.width - 1);
    expect(hide.height).toBeGreaterThanOrEqual(40);
  });
});

test.describe("From date", () => {
  const toggle = (page: import("@playwright/test").Page) => page.locator("mp-datebar .to-toggle");
  const from = (page: import("@playwright/test").Page) => page.getByLabel("From", { exact: true });

  test("is hidden by default; the calendar button toggles it (aria-expanded)", async ({ page }) => {
    await openApp(page, "?l=sst-mur&d=2026-12-05");
    await expect(from(page)).toBeHidden();
    await expect(toggle(page)).toHaveAttribute("aria-expanded", "false");
    await expect(toggle(page)).toHaveAttribute("aria-controls", "from-control");
    await expect(toggle(page)).toHaveAccessibleName("Show From date");
    await toggle(page).click();
    await expect(toggle(page)).toHaveAttribute("aria-expanded", "true");
    await expect(from(page)).toBeVisible();
    await expect(from(page)).toHaveValue("");
    await toggle(page).click();
    await expect(from(page)).toBeHidden();
  });

  test("makes a window of days in the URL; hiding keeps it and shows it in the button name", async ({
    page,
  }) => {
    await openApp(page, "?l=sst-mur&d=2026-12-05");
    const input = await openFrom(page);
    await input.fill("2026-12-01");
    await input.dispatchEvent("change");
    const window = { unit: "day", end: "2026-12-05", days: 5 };
    expect((await state(page)).when).toEqual(window);
    await expect.poll(() => new URL(page.url()).search).toContain("d=2026-12-05,5d&");
    await toggle(page).click(); // hide
    expect((await state(page)).when).toEqual(window);
    await expect(toggle(page)).toHaveAccessibleName("Show From date (2026-12-01)");
    await expect(toggle(page)).toHaveClass(/has-value/);
    await toggle(page).click(); // show again
    await expect(from(page)).toHaveValue("2026-12-01");
  });

  test("the clear button goes back to one day and hides the control", async ({ page }) => {
    await openApp(page, "?l=sst-mur&d=2026-12-05,5d");
    await page.getByRole("button", { name: "Clear the From date" }).click();
    expect((await state(page)).when).toEqual({ unit: "day", end: "2026-12-05", days: 1 });
    await expect.poll(() => new URL(page.url()).search).toContain("d=2026-12-05&");
    await expect(from(page)).toBeHidden();
    await expect(toggle(page)).toHaveAttribute("aria-expanded", "false");
    await expect(toggle(page)).toBeFocused();
  });

  test("moving the date moves the whole window", async ({ page }) => {
    await openApp(page, "?l=sst-mur&d=2026-12-05,5d");
    await page.getByLabel("Date (UTC)").fill("2026-12-08");
    await page.getByLabel("Date (UTC)").dispatchEvent("change");
    expect((await state(page)).when).toEqual({ unit: "day", end: "2026-12-08", days: 5 });
    await expect(from(page)).toHaveValue("2026-12-04");
  });

  test("a range on load opens the control, also from an older link with d2=", async ({ page }) => {
    for (const query of ["d=2026-12-05,5d", "d=2026-12-01&d2=2026-12-05"]) {
      await openApp(page, `?l=sst-mur&${query}`);
      await expect(toggle(page)).toHaveAttribute("aria-expanded", "true");
      await expect(page.getByLabel("Date (UTC)")).toHaveValue("2026-12-05");
      await expect(from(page)).toHaveValue("2026-12-01");
      await expect.poll(() => new URL(page.url()).search).toContain("d=2026-12-05,5d&");
      expect(new URL(page.url()).search).not.toContain("d2=");
    }
  });

  test("stays inside the bar on a phone with 40px targets", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 780 });
    await openApp(page, "?l=sst-mur&d=2026-12-05,5d");
    const bar = (await page.locator("mp-datebar .bar").boundingBox())!;
    expect(bar.x + bar.width).toBeLessThanOrEqual(390);
    for (const loc of [from(page), page.getByLabel("Clear the From date"), toggle(page)]) {
      const b = (await loc.boundingBox())!;
      expect(b.height).toBeGreaterThanOrEqual(40 - 0.5);
      expect(b.x + b.width).toBeLessThanOrEqual(390);
    }
  });
});

test.describe("collapsible date bar", () => {
  const pill = (page: import("@playwright/test").Page) => page.locator("mp-datebar .pill");
  const box = async (page: import("@playwright/test").Page, sel: string) =>
    (await page.locator(sel).first().boundingBox())!;
  const overlaps = (a: { x: number; y: number; width: number; height: number }, b: typeof a) =>
    a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

  test("collapse shows a pill with the date; the pill restores the bar and focus", async ({ page }) => {
    await openApp(page, "?l=level&d=2026-12-13");
    await page.getByRole("button", { name: "Hide date bar" }).click();
    await expect(page.locator("mp-datebar .bar")).toHaveCount(0);
    await expect(pill(page)).toHaveText("2026-12-13");
    await expect(pill(page)).toBeFocused();
    await expect(pill(page)).toHaveAccessibleName(/^2026-12-13.*show date bar/i);
    await pill(page).click();
    await expect(page.locator("mp-datebar .bar")).toBeVisible();
    await expect(page.getByRole("button", { name: "Hide date bar" })).toBeFocused();
  });

  test("the pill follows the date and shows the time for a sub-daily layer", async ({ page }) => {
    await openApp(page, "?l=geocolor-east&d=2026-12-13T12:00Z");
    await page.getByRole("button", { name: "Hide date bar" }).click();
    await expect(pill(page)).toHaveText("2026-12-13 12:00");
    await expect(pill(page)).toHaveAccessibleName(/^2026-12-13 12:00 UTC/);
    await page.keyboard.press("[");
    await expect(pill(page)).not.toHaveText("2026-12-13 12:00");
  });

  test("the choice survives a reload and is not in the URL", async ({ page }) => {
    await openApp(page, "?l=level&d=2026-12-13");
    await page.getByRole("button", { name: "Hide date bar" }).click();
    await page.reload();
    await expect(pill(page)).toBeVisible();
    expect(new URL(page.url()).search).not.toMatch(/collaps|bar/);
    await pill(page).click();
    await page.reload();
    await expect(page.locator("mp-datebar .bar")).toBeVisible();
  });

  test("does not overlap the scale line or the Source line, and frees the space", async ({ page }) => {
    await openApp(page, "?l=level&d=2026-12-13");
    const open = await box(page, "mp-datebar .bar");
    await page.getByRole("button", { name: "Hide date bar" }).click();
    const p = (await pill(page).boundingBox())!;
    expect(p.y + p.height).toBeLessThanOrEqual(page.viewportSize()!.height);
    expect(p.y).toBeGreaterThan(open.y);
    for (const sel of ["mp-attribution", ".mp-scale-metric", ".mp-scale-imperial"]) {
      const el = page.locator(sel).first();
      if (!(await el.isVisible())) continue;
      expect(overlaps(p, (await el.boundingBox())!), sel).toBe(false);
    }
  });

  test("a collapsed pill is axe-clean", async ({ page }) => {
    await openApp(page, "?l=level&d=2026-12-13");
    await page.getByRole("button", { name: "Hide date bar" }).click();
    const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
    const mine = r.violations.filter(
      (v) =>
        ["serious", "critical"].includes(v.impact ?? "") &&
        v.nodes.some((n) => JSON.stringify(n.target).includes("mp-datebar")),
    );
    expect(mine).toEqual([]);
  });
});

test.describe("hour and minute selects", () => {
  test("are absent for a daily layer", async ({ page }) => {
    await openApp(page, "?l=level&d=2026-12-10");
    await expect(page.getByLabel("Hour (UTC)")).toHaveCount(0);
    await expect(page.getByLabel("Minute (UTC)")).toHaveCount(0);
    await expect(page.locator("mp-datebar .utc")).toHaveCount(0);
  });

  test("carry a UTC suffix, labels and a tooltip with a GOES layer", async ({ page }) => {
    await openApp(page, "?l=geocolor-east&d=2026-12-10T12:00Z");
    const hour = page.getByLabel("Hour (UTC)");
    await expect(hour).toBeVisible();
    await expect(hour).toHaveAttribute("title", /used by hourly and 10-minute layers/);
    await expect(page.locator("mp-datebar .utc")).toHaveText("UTC");
    await expect(page.locator("mp-datebar label[for=hour]")).toHaveText("Hour");
    await expect(page.locator("mp-datebar label[for=minute]")).toHaveText("Min");
  });

  test("are enabled with a GOES layer", async ({ page }) => {
    await openApp(page, "?l=geocolor-east&d=2026-12-10T12:00Z");
    await expect(page.getByLabel("Hour (UTC)")).toBeEnabled();
    await expect(page.getByLabel("Minute (UTC)")).toBeEnabled();
  });

  test("pass axe in both states", async ({ page }) => {
    for (const q of ["?l=level&d=2026-12-10", "?l=geocolor-east&d=2026-12-10T12:00Z"]) {
      await openApp(page, q);
      const r = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
        .analyze();
      expect(r.violations.filter((v) => v.impact === "serious" || v.impact === "critical")).toEqual([]);
    }
  });
});
