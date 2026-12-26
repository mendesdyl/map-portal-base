// A portal with a timeline of its own in the place of the date bar (src/fixtures/timelineFeature.ts).
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { mockCoverage, prepare } from "./helpers";
import { waitForRender } from "../testing/page";

const NOW = "2026-12-14T12:34:00Z";
const slot = (page: Page) => page.locator("mp-time-control");
const slider = (page: Page) => page.getByRole("slider", { name: "Day" });
const hide = (page: Page) => slot(page).getByRole("button", { name: "Hide timeline" });
const pill = (page: Page) => slot(page).getByRole("button", { name: /show timeline$/ });
const saved = (page: Page) => page.evaluate(() => localStorage.getItem("mp.datebar.collapsed"));

/** Opens it, by default with a layer of days, and gives what went wrong on the page. */
async function open(page: Page, query = "?l=level&d=2026-12-10", fault = ""): Promise<string[]> {
  await page.clock.install({ time: new Date(NOW) });
  await prepare(page);
  await mockCoverage(page.context());
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`/e2e/pages/timeline.html${query}#${encodeURIComponent(fault)}`);
  await expect(page.locator("mp-time-control, mp-datebar").locator(".bar, .pill")).toBeVisible();
  await waitForRender(page);
  return errors;
}

test("stands where the date bar stands, and the date bar is gone", async ({ page }) => {
  const errors = await open(page);
  await expect(page.locator("mp-datebar")).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Date selection" })).toHaveCount(1);
  await expect(slider(page)).toHaveAttribute("aria-valuetext", "2026-12-10");
  const [bar, own, all] = [
    await slot(page).locator(".bar").boundingBox(),
    await page.locator("test-timeline").boundingBox(),
    page.viewportSize(),
  ];
  // It asks for 640 px, and gets less where there is less.
  expect(own!.width).toBeGreaterThan(Math.min(600, all!.width * 0.6));
  expect(own!.width).toBeLessThanOrEqual(640);
  // Its own styles count: the label, the slider and the day stand in a row.
  const [label, day] = [page.getByText("Day", { exact: true }), page.locator("test-timeline output")];
  const middle = async (l: Locator) => ((b) => b!.y + b!.height / 2)(await l.boundingBox());
  expect(Math.abs((await middle(label)) - (await middle(day)))).toBeLessThan(2);
  expect(Math.abs((await middle(slider(page))) - (await middle(day)))).toBeLessThan(2);
  expect(bar!.x).toBeGreaterThanOrEqual(0);
  expect(bar!.x + bar!.width).toBeLessThanOrEqual(all!.width);
  expect(bar!.y).toBeGreaterThan(all!.height / 2);
  const legend = await page.locator("mp-legend").boundingBox();
  const apart = bar!.x + bar!.width <= legend!.x || legend!.y + legend!.height <= bar!.y;
  expect(apart, "the legend is beside it or above it").toBe(true);
  const { violations } = await new AxeBuilder({ page }).include("mp-app").analyze();
  expect(violations.filter((v) => ["serious", "critical"].includes(v.impact ?? ""))).toEqual([]);
  expect(errors).toEqual([]);
});

test("sets the time for the layers and the address, and follows it", async ({ page }) => {
  await open(page);
  const asked = page.waitForRequest((r) => r.url().includes("/2026-12-09/"));
  await slider(page).press("ArrowLeft");
  await asked;
  await expect(page).toHaveURL(/d=2026-12-09/);
  // The keys of the date bar, from anywhere but a field.
  await page.locator("#portal canvas").first().hover();
  await page.getByRole("button", { name: "Layers", exact: true }).focus();
  await page.keyboard.press("]");
  await page.keyboard.press("]");
  await expect(slider(page)).toHaveAttribute("aria-valuetext", "2026-12-11");
  await expect(page).toHaveURL(/d=2026-12-11/);
  await slider(page).press("End");
  await expect(slider(page)).toHaveAttribute("aria-valuetext", "2026-12-14");
  await slider(page).press("ArrowRight"); // not into the future
  await expect(slider(page)).toHaveAttribute("aria-valuetext", "2026-12-14");
});

test("retracts to a pill with the time and comes back, with the focus, and stays so", async ({ page }) => {
  await open(page);
  // The button comes after the control in the order of the keys.
  await slider(page).focus();
  await page.keyboard.press("Tab");
  await expect(hide(page)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(pill(page)).toBeFocused();
  await expect(pill(page)).toHaveAccessibleName("2026-12-10, show timeline");
  await expect(slider(page)).toHaveCount(0);
  expect(await saved(page)).toBe("1");
  await page.keyboard.press("[");
  await expect(pill(page)).toHaveAccessibleName("2026-12-09, show timeline");
  await expect(page).toHaveURL(/d=2026-12-09/);

  await page.reload();
  await expect(pill(page)).toBeVisible();
  await pill(page).click();
  await expect(hide(page)).toBeFocused();
  await expect(slider(page)).toHaveAttribute("aria-valuetext", "2026-12-09");
  expect(await saved(page)).toBeNull();
});

test("a layer with hours keeps the window on a time that it has", async ({ page }) => {
  await open(page, "?l=level&d=2026-12-10");
  await hide(page).click();
  await expect(pill(page)).toBeVisible();
  await page.evaluate(() => (location.search = "?l=hourly&d=2026-12-13T18:05Z"));
  await expect(pill(page)).toHaveAccessibleName(/^2026-12-13 18:00 UTC, show timeline$/);
});

for (const [width, height] of [
  [640, 400],
  [320, 256],
] as const) {
  test.describe(`a small window, ${width} by ${height}`, () => {
    test.use({ viewport: { width, height } });
    test("shows it as its pill, and gives it room when it is opened", async ({ page, isMobile }) => {
      test.skip(isMobile, "viewport is set by this test");
      await open(page);
      await expect(pill(page)).toBeVisible();
      expect(await saved(page)).toBeNull();
      await pill(page).click();
      await expect(slider(page)).toBeVisible();
      const bar = (await slot(page).locator(".bar").boundingBox())!;
      expect(bar.y).toBeGreaterThanOrEqual(0);
      expect(bar.y + bar.height).toBeLessThanOrEqual(height);
      expect(bar.x + bar.width).toBeLessThanOrEqual(width);
      await slider(page).click({ trial: true }); // nothing covers it
      await hide(page).click();
      await expect(pill(page)).toBeVisible();
      expect(await saved(page)).toBeNull(); // for this visit only
    });
  });
}

for (const fault of ["no code", "at once", "later"]) {
  test(`one that fails (${fault}) is said, and the date bar takes its place`, async ({ page }) => {
    const errors = await open(page, undefined, fault);
    if (fault === "later") {
      await expect(slider(page)).toBeVisible();
      await page.getByRole("button", { name: "Layers", exact: true }).focus();
      await page.keyboard.press("[");
    }
    await expect(page.locator("mp-status")).toContainText(
      "The timeline could not be shown. The date bar is there in its place.",
    );
    await expect(slot(page)).toHaveCount(0);
    await expect(page.locator("mp-datebar #date")).toHaveValue(
      fault === "later" ? "2026-12-09" : "2026-12-10",
    );
    await page.locator("mp-datebar").getByRole("button", { name: "Previous date" }).click();
    await expect(page).toHaveURL(fault === "later" ? /d=2026-12-08/ : /d=2026-12-09/);
    expect(errors).toEqual([]);
  });
}
