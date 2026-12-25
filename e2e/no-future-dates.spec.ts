import { expect, test } from "@playwright/test";
import { openApp, openFrom, state } from "./helpers";

// Fixed clock: "today" is 2026-12-14 (UTC).
test.describe("future dates are not selectable", () => {
  test.beforeEach(async ({ page }) => {
    await page.clock.install({ time: new Date("2026-12-14T12:00:00Z") });
  });

  test("next is disabled at today and the strip has no future days", async ({ page }) => {
    await openApp(page, "?d=2026-12-12");
    const next = page.getByRole("button", { name: "Next date" });
    await expect(next).toBeEnabled();
    const days = page.locator("mp-datebar ol.strip button.day");
    // Selection near today: the strip ends at today (14 Dec), nothing after it.
    await expect(days.last().locator(".visually-hidden")).toHaveText("Monday, December 14, 2026");
    await expect(page.locator('mp-datebar button.day[title*="December 15"]')).toHaveCount(0);
    await page.getByRole("button", { name: "Today" }).click();
    expect((await state(page)).when.end).toBe("2026-12-14");
    await expect(next).toBeDisabled();
    await expect(next).toHaveAttribute("aria-disabled", "true");
    await expect(page.getByLabel("Date (UTC)")).toHaveAttribute("max", "2026-12-14");
    await page.locator("#map").click();
    await page.keyboard.press("]");
    expect((await state(page)).when.end).toBe("2026-12-14");
  });

  test("typing a future date ends on today", async ({ page }) => {
    await openApp(page, "?d=2026-12-10");
    const input = page.getByLabel("Date (UTC)");
    await input.fill("2027-03-01");
    await input.dispatchEvent("change");
    expect((await state(page)).when.end).toBe("2026-12-14");
    await expect(input).toHaveValue("2026-12-14");
  });

  test("the From date is at most 31 days back and never after the date", async ({ page }) => {
    const when = async () => (await state(page)).when;
    await openApp(page, "?d=2026-12-10");
    const from = await openFrom(page);
    await expect(from).toHaveAttribute("max", "2026-12-10");
    await expect(from).toHaveAttribute("min", "2026-11-10");
    await from.fill("2026-01-01");
    await from.dispatchEvent("change");
    expect(await when()).toEqual({ unit: "day", end: "2026-12-10", days: 31 });
    await expect(from).toHaveValue("2026-11-10");
    await from.fill("2026-12-12");
    await from.dispatchEvent("change");
    expect(await when()).toEqual({ unit: "day", end: "2026-12-10", days: 1 });
    // An older link whose range ends in the future ends today.
    await openApp(page, "?d=2026-12-01&d2=2030-01-01");
    expect((await when()).end).toBe("2026-12-14");
  });

  test("a future d= or legacy date= in the URL clamps to today and is rewritten", async ({ page }) => {
    await openApp(page, "?d=2030-01-01");
    expect((await state(page)).when.end).toBe("2026-12-14");
    await expect.poll(() => new URL(page.url()).search).toContain("d=2026-12-14");
    await openApp(page, "?layer1=sla&date=20300101");
    expect((await state(page)).when.end).toBe("2026-12-14");
    await expect.poll(() => new URL(page.url()).search).toContain("d=2026-12-14");
  });
});
