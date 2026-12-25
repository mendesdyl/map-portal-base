import { expect, test, type Page } from "@playwright/test";
import { openApp, openFrom, prepare, state, switchLayer } from "./helpers";

// Fixed clock: now is 2026-12-14 12:34 UTC.
const NOW = "2026-12-14T12:34:00Z";
/** The day and the time of day at the end of the window. */
const st = async (page: Page) => {
  const { unit, end } = (await state(page)).when;
  return { date: end.slice(0, 10), time: unit === "minute" ? end.slice(11, 16) : null };
};
const search = (page: Page) => new URL(page.url()).search;

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: new Date(NOW) });
  // A deterministic snapshot: the ten-minute layer's newest slot is 12:10 today, the hourly one's 10:00.
  await page.route("**/snapshots/latest.json", (r) =>
    r.fulfill({
      json: {
        generated: NOW,
        layers: {
          "geocolor-east": { latest: "2026-12-14", latestTime: "12:10" },
          hourly: { latest: "2026-12-14", latestTime: "10:00" },
        },
      },
    }),
  );
});

const TEN_MIN_TILES = "/GOES-East_ABI_GeoColor/";
const slots = (urls: string[]) => [
  ...new Set(
    urls.filter((u) => u.includes(TEN_MIN_TILES)).map((u) => /GeoColor\/default\/([^/]+)\//.exec(u)![1]),
  ),
];

test("a 10-minute layer shows hour and minute controls and steps by 10 minutes", async ({ page }) => {
  const urls = await prepare(page);
  await openApp(page, "?l=geocolor-east&d=2026-12-10T12:00Z");
  await expect(page.getByLabel("Hour (UTC)")).toHaveValue("12");
  await expect(page.getByLabel("Minute (UTC)")).toHaveValue("00");
  await expect(page.getByLabel("Minute (UTC)").locator("option")).toHaveCount(6);
  await page.getByRole("button", { name: "Next date" }).click();
  await expect(page.getByLabel("Minute (UTC)")).toHaveValue("10");
  expect(await st(page)).toMatchObject({ date: "2026-12-10", time: "12:10" });
  await expect.poll(() => search(page)).toContain("d=2026-12-10T12:10Z");
  await expect.poll(() => slots(urls)).toContain("2026-12-10T12:10:00Z");
  // [ steps back, and crossing the hour works.
  await page.locator("#map").click();
  await page.keyboard.press("[");
  await page.keyboard.press("[");
  expect((await st(page)).time).toBe("11:50");
  await expect(page.getByLabel("Hour (UTC)")).toHaveValue("11");
  await expect.poll(() => slots(urls)).toContain("2026-12-10T11:50:00Z");
});

test("picking the hour and minute sets the time and keeps it in the URL", async ({ page }) => {
  await openApp(page, "?l=geocolor-east&d=2026-12-10T12:00Z");
  await page.getByLabel("Hour (UTC)").selectOption("03");
  await page.getByLabel("Minute (UTC)").selectOption("40");
  expect((await st(page)).time).toBe("03:40");
  await expect.poll(() => search(page)).toContain("d=2026-12-10T03:40Z");
  await page.reload();
  await expect(page.getByLabel("Hour (UTC)")).toHaveValue("03");
  await expect(page.getByLabel("Minute (UTC)")).toHaveValue("40");
});

test("an hourly product shows an hour control only and requests the hour's file", async ({ page }) => {
  const urls = await prepare(page);
  await openApp(page, "?l=hourly&d=2026-12-10T12:00Z");
  await expect(page.getByLabel("Hour (UTC)")).toBeEnabled();
  await expect(page.getByLabel("Minute (UTC)")).toHaveCount(0);
  await page.getByRole("button", { name: "Next date" }).click();
  expect((await st(page)).time).toBe("13:00");
  await expect
    .poll(() => urls.some((u) => u.includes("/Test_Hourly_Temperature/default/2026-12-10T13:00:00Z/")))
    .toBe(true);
  expect(urls.some((u) => u.includes("/Test_Hourly_Temperature/default/2026-12-10T12:00:00Z/"))).toBe(true);
});

test("never goes past now: the newest slot is the last one, later hours and minutes are disabled", async ({
  page,
}) => {
  await openApp(page, "?l=geocolor-east&d=2026-12-14T12:20Z");
  const next = page.getByRole("button", { name: "Next date" });
  await expect(next).toBeEnabled();
  await next.click();
  expect((await st(page)).time).toBe("12:30"); // 12:34 now → newest 10-minute slot
  await expect(next).toBeDisabled();
  await page.locator("#map").click();
  await page.keyboard.press("]");
  expect((await st(page)).time).toBe("12:30");
  await expect(page.getByLabel("Hour (UTC)").locator("option[value='13']")).toBeDisabled();
  await expect(page.getByLabel("Hour (UTC)").locator("option[value='12']")).toBeEnabled();
  await expect(page.getByLabel("Minute (UTC)").locator("option[value='40']")).toBeDisabled();
});

test("a future time or date in the URL is clamped and snapped to a slot", async ({ page }) => {
  await openApp(page, "?l=geocolor-east&d=2026-12-14T23:50Z");
  // 23:50 is in the future: it becomes the newest 10-minute slot (12:34 now → 12:30).
  expect(await st(page)).toMatchObject({ date: "2026-12-14", time: "12:30" });
  await expect(page.getByRole("button", { name: "Next date" })).toBeDisabled();
  await openApp(page, "?l=geocolor-east&d=2030-01-01T10:07Z");
  const s = await st(page);
  expect(s.date).toBe("2026-12-14");
  expect(`${s.date}T${s.time ?? "00:00"}` <= "2026-12-14T12:34").toBe(true);
});

test("a fresh load starts at the layer's latest slot, not 00:00", async ({ page }) => {
  await openApp(page, "?l=geocolor-east");
  expect(await st(page)).toMatchObject({ date: "2026-12-14", time: "12:10" });
  await expect.poll(() => search(page)).toContain("d=2026-12-14T12:10Z");
  // Without a snapshot entry it falls back to now minus the lag (60 min), snapped: 11:30.
  await page.route("**/snapshots/latest.json", (r) => r.fulfill({ json: { generated: NOW, layers: {} } }));
  await openApp(page, "?l=geocolor-east");
  expect(await st(page)).toMatchObject({ date: "2026-12-14", time: "11:30" });
});

test("turning a layer with slots on asks for the picture of the time that the date bar shows", async ({
  page,
}) => {
  const urls = await prepare(page);
  await openApp(page, "?l=sst-mur&d=2026-12-14");
  await switchLayer(page, TEN_MIN, true);
  await expect(page.getByLabel("Hour (UTC)")).toHaveValue("12");
  await expect(page.getByLabel("Minute (UTC)")).toHaveValue("10");
  await expect.poll(() => slots(urls).at(-1)).toBe("2026-12-14T12:10:00Z");
});

const HOURLY = "Sea surface temperature, hourly";
const TEN_MIN = "GeoColor, every 10 minutes (GOES-East)";

test("a daily layer alone shows no time controls and no time in the URL", async ({ page }) => {
  await openApp(page, "?l=sst-mur&d=2026-12-12T09:20Z");
  await expect(page.getByLabel("Hour (UTC)")).toHaveCount(0);
  await expect(page.getByLabel("Minute (UTC)")).toHaveCount(0);
  await expect(page.locator("mp-datebar .utc")).toHaveCount(0);
  // A stale time from a legacy permalink is dropped.
  await expect.poll(async () => (await st(page)).time).toBeNull();
  await expect.poll(() => search(page)).not.toMatch(/d=[^&]*T/);
  await expect.poll(() => search(page)).toContain("d=2026-12-12");
});

test("hour, then minute, appear with the layers that need them and leave with them", async ({ page }) => {
  await openApp(page, "?l=sst-mur&d=2026-12-12");
  const hour = page.getByLabel("Hour (UTC)");
  const minute = page.getByLabel("Minute (UTC)");
  await expect(hour).toHaveCount(0);
  await switchLayer(page, HOURLY, true);
  await expect(hour).toBeVisible();
  await expect(minute).toHaveCount(0);
  await expect(hour.locator("option")).toHaveCount(24);
  await expect(page.locator("mp-datebar .utc")).toHaveText("UTC");
  await switchLayer(page, TEN_MIN, true);
  await expect(minute).toBeVisible();
  await expect(minute.locator("option")).toHaveText(["00", "10", "20", "30", "40", "50"]);
  await hour.selectOption("09");
  await minute.selectOption("20");
  expect(await st(page)).toMatchObject({ date: "2026-12-12", time: "09:20" });
  await expect.poll(() => search(page)).toContain("d=2026-12-12T09:20Z");
  // Dropping the 10-minute layer leaves the hourly one: Hour only, time on the hour.
  await switchLayer(page, TEN_MIN, false);
  await expect(minute).toHaveCount(0);
  await expect(hour).toBeVisible();
  // Dropping the last sub-daily layer removes the controls and the time.
  await switchLayer(page, HOURLY, false);
  await expect(hour).toHaveCount(0);
  await expect(page.locator("mp-datebar .utc")).toHaveCount(0);
  await expect.poll(async () => (await st(page)).time).toBeNull();
  await expect.poll(() => search(page)).not.toMatch(/d=[^&]*T/);
});

test("the retracted pill shows only the date without a sub-daily layer", async ({ page }) => {
  await openApp(page, "?l=sst-mur&d=2026-12-12");
  await page.getByRole("button", { name: "Hide date bar" }).click();
  await expect(page.locator("mp-datebar .pill-text")).toHaveText("2026-12-12");
});

test("adding a layer with hours and minutes brings a retracted bar up; retracting keeps the preference", async ({
  page,
}) => {
  await openApp(page, "?l=sst-mur&d=2026-12-12");
  await page.getByRole("button", { name: "Hide date bar" }).click();
  await expect(page.locator("mp-datebar .pill")).toBeVisible();
  await switchLayer(page, HOURLY, true);
  await expect(page.getByLabel("Hour (UTC)")).toBeVisible();
  await expect(page.locator("mp-datebar .pill")).toHaveCount(0);
  // The saved choice is still "retracted": hiding again goes back to the pill and stays saved.
  expect(await page.evaluate(() => localStorage.getItem("mp.datebar.collapsed"))).toBe("1");
  await page.getByRole("button", { name: "Hide date bar" }).click();
  await expect(page.locator("mp-datebar .pill")).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("mp.datebar.collapsed"))).toBe("1");
  // A link that already carries such a layer keeps the saved choice on load.
  await openApp(page, "?l=hourly&d=2026-12-12T03:00Z");
  await expect(page.locator("mp-datebar .pill")).toBeVisible();
});

test("on today the later hours and minutes are disabled for a sub-daily layer", async ({ page }) => {
  await openApp(page, "?l=geocolor-east&d=2026-12-14T12:00Z");
  await expect(page.getByLabel("Hour (UTC)").locator("option[value='13']")).toBeDisabled();
  await expect(page.getByLabel("Hour (UTC)").locator("option[value='12']")).toBeEnabled();
  await expect(page.getByLabel("Minute (UTC)").locator("option[value='40']")).toBeDisabled();
  await expect(page.getByLabel("Minute (UTC)").locator("option[value='30']")).toBeEnabled();
});

test("the bar stays compact and fits a 320 px screen without time controls", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await openApp(page, "?l=sst-mur&d=2026-12-12");
  const box = await page.locator("mp-datebar .bar").boundingBox();
  expect(box).not.toBeNull();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(320);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test("an unset time moves off 00:00 when that day has no 00:00 file", async ({ page }) => {
  await page.route("**/snapshots/slots.json", (r) =>
    r.fulfill({
      json: {
        generated: NOW,
        days: 1,
        layers: { hourly: { step: "PT1H", days: { "2026-12-12": "0300,0400,1500" } } },
      },
    }),
  );
  await openApp(page, "?l=sst-mur&d=2026-12-12");
  await switchLayer(page, HOURLY, true);
  await expect.poll(async () => (await st(page)).time).toBe("03:00");
  await expect(page.getByLabel("Hour (UTC)")).toHaveValue("03");
  await expect.poll(() => search(page)).toContain("d=2026-12-12T03:00Z");
});

// Availability from the slots snapshot. The loader is written by another agent (ctx.slots is still
// `noSlots` on this branch), so the fixture below is not read yet.
test("only hours and minutes with a file are enabled; a date change snaps to the nearest slot", async ({
  page,
}) => {
  await page.route("**/snapshots/slots.json", (r) =>
    r.fulfill({
      json: {
        generated: NOW,
        days: 3,
        layers: {
          "geocolor-east": {
            step: "PT10M",
            days: {
              "2026-12-12": "0300,0310,0750",
              "2026-12-13": "0420,0430",
              "2026-12-14": "0000,0010",
            },
          },
        },
      },
    }),
  );
  await openApp(page, "?l=geocolor-east&d=2026-12-12T03:10Z");
  const hour = page.getByLabel("Hour (UTC)");
  const minute = page.getByLabel("Minute (UTC)");
  await expect(hour.locator("option[value='04']")).toBeDisabled();
  await expect(hour.locator("option[value='04']")).toHaveText(/no data/);
  await expect(hour.locator("option[value='07']")).toBeEnabled();
  await expect(minute.locator("option[value='20']")).toBeDisabled();
  await expect(minute.locator("option[value='00']")).toBeEnabled();
  // Next slot skips the gap: 03:10 -> 07:50.
  await page.getByRole("button", { name: "Next date" }).click();
  expect(await st(page)).toMatchObject({ date: "2026-12-12", time: "07:50" });
  // Next day has no 07:50: the nearest earlier slot is none, so the earliest later one, 04:20.
  await page.getByRole("button", { name: "Next date" }).click();
  expect(await st(page)).toMatchObject({ date: "2026-12-13", time: "04:20" });
  // A date picked from the strip snaps to the nearest slot on that day.
  await page.getByRole("button", { name: /December 12, 2026/ }).click();
  expect((await st(page)).time).toBe("03:10");
});

test.describe("the From date and the time of day", () => {
  const from = (page: Page) => page.getByLabel("From", { exact: true });
  const fill = async (page: Page, day: string) => {
    await from(page).fill(day);
    await from(page).dispatchEvent("change");
  };
  const clear = (page: Page) => page.getByRole("button", { name: "Clear the From date" }).click();
  const slot = { unit: "minute", end: "2026-12-12T18:30Z", minutes: 10 };

  test("clearing it without a range leaves the time alone", async ({ page }) => {
    const urls = await prepare(page);
    await openApp(page, "?l=geocolor-east&d=2026-12-12T18:30Z");
    await page.locator("mp-datebar .to-toggle").click();
    await clear(page);
    await expect(from(page)).toBeHidden();
    expect((await state(page)).when).toEqual(slot);
    await openFrom(page);
    await fill(page, "2026-12-12"); // the date itself: no range either
    expect((await state(page)).when).toEqual(slot);
    expect(slots(urls)).toEqual(["2026-12-12T18:30:00Z"]);
  });

  test("setting it and taking it away again brings the time back", async ({ page }) => {
    await openApp(page, "?l=geocolor-east&d=2026-12-12T18:30Z");
    await openFrom(page);
    for (const undo of [() => fill(page, ""), () => clear(page)]) {
      await openFrom(page);
      await fill(page, "2026-12-10");
      expect((await state(page)).when).toEqual({ unit: "day", end: "2026-12-12", days: 3 });
      await undo();
      expect((await state(page)).when).toEqual(slot);
      await expect(page.getByLabel("Hour (UTC)")).toHaveValue("18");
    }
    // Also on another day than it was set on.
    await openFrom(page);
    await fill(page, "2026-12-10");
    await page.getByRole("button", { name: "Previous date" }).click();
    await clear(page);
    expect((await state(page)).when).toEqual({ ...slot, end: "2026-12-11T18:30Z" });
  });

  test("Today, at the newest time, gives the newest time with a range too", async ({ page }) => {
    await openApp(page, "?l=geocolor-east&d=2026-12-12,3d");
    const today = page.getByRole("button", { name: "Today" });
    await expect(today).toHaveAttribute("title", "Today, at the newest time");
    await today.click();
    expect(await st(page)).toEqual({ date: "2026-12-14", time: "12:10" });
    await expect(page.getByLabel("Hour (UTC)")).toHaveValue("12");
  });
});

test("the time controls fit a 390 px wide screen", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 780 });
  await openApp(page, "?l=geocolor-east&d=2026-12-10T12:00Z");
  const box = await page.locator("mp-datebar .bar").boundingBox();
  expect(box).not.toBeNull();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(390);
  for (const label of ["Hour (UTC)", "Minute (UTC)", "Previous date", "Next date"]) {
    const b = await page.getByLabel(label).boundingBox();
    expect(b, label).not.toBeNull();
    expect(b!.x + b!.width, label).toBeLessThanOrEqual(390);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});
