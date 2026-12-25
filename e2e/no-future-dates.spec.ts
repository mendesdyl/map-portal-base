import { expect, test } from "@playwright/test";
import { openApp, openTo, state } from "./helpers";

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
    expect((await state(page)).date).toBe("2026-12-14");
    await expect(next).toBeDisabled();
    await expect(next).toHaveAttribute("aria-disabled", "true");
    await expect(page.getByLabel("Date (UTC)")).toHaveAttribute("max", "2026-12-14");
    await page.locator("#map").click();
    await page.keyboard.press("]");
    expect((await state(page)).date).toBe("2026-12-14");
  });

  test("typing a future date ends on today", async ({ page }) => {
    await openApp(page, "?d=2026-12-10");
    const input = page.getByLabel("Date (UTC)");
    await input.fill("2027-03-01");
    await input.dispatchEvent("change");
    expect((await state(page)).date).toBe("2026-12-14");
    await expect(input).toHaveValue("2026-12-14");
  });

  test("the To date cannot be in the future or before the date", async ({ page }) => {
    await openApp(page, "?d=2026-12-10");
    const to = await openTo(page);
    await expect(to).toHaveAttribute("max", "2026-12-14");
    await expect(to).toHaveAttribute("min", "2026-12-10");
    await to.fill("2027-03-01");
    await to.dispatchEvent("change");
    expect((await state(page)).dateEnd).toBe("2026-12-14");
    await to.fill("2026-12-01");
    await to.dispatchEvent("change");
    expect((await state(page)).dateEnd).toBe("2026-12-10");
    await openApp(page, "?d=2026-12-01&d2=2030-01-01");
    expect((await state(page)).dateEnd).toBe("2026-12-14");
  });

  test("a future d= or legacy date= in the URL clamps to today and is rewritten", async ({ page }) => {
    await openApp(page, "?d=2030-01-01");
    expect((await state(page)).date).toBe("2026-12-14");
    await expect.poll(() => new URL(page.url()).search).toContain("d=2026-12-14");
    await openApp(page, "?layer1=sla&date=20300101");
    expect((await state(page)).date).toBe("2026-12-14");
    await expect.poll(() => new URL(page.url()).search).toContain("d=2026-12-14");
  });
});
