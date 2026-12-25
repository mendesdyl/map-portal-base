// The length of the window: the choice on the date bar, what is asked for, and what a layer cannot show.
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { editLayers, openApp, openOnTheMap, prepare, state, switchLayer } from "./helpers";

const NOW = "2026-12-14T12:34:00Z";
const TILES = "https://gibs.earthdata.nasa.gov/wmts/epsg3857/best";
const layer = (id: string, title: string, time: object) => ({
  id,
  title,
  group: "imagery",
  kind: "imagery",
  status: "active",
  attribution: "Test Data Office",
  source: {
    type: "xyz-time",
    url: `${TILES}/Window_${id}/{start}_{end}/{z}/{y}/{x}.png`,
    projection: "EPSG:3857",
    tileSize: 256,
    minZoom: 0,
    maxZoom: 7,
    time,
  },
});
const TEN = "Up to ten days";
const RECENT = "Days or hours";

/** Opens the app with two layers that take a window. Returns what each has asked for, as "start_end". */
async function open(page: Page, query: string) {
  const urls = await prepare(page);
  await editLayers(page, "imagery", (layers) =>
    layers.push(
      layer("ten", TEN, { step: "P1D", window: { day: { min: 1, max: 10 } } }),
      layer("recent", RECENT, {
        step: "PT10M",
        window: { day: { min: 1, max: 31 }, minute: { min: 10, max: 1440 } },
      }),
    ),
  );
  await openApp(page, query);
  return (id: string) => {
    const asked = urls.filter((u) => u.includes(`/Window_${id}/`)).map((u) => decodeURI(u).split("/")[7]!);
    return [...new Set(asked)];
  };
}
const length = (page: Page) => page.getByLabel("Length", { exact: true });
const search = (page: Page) => new URL(page.url()).search;
const notice = (page: Page) => page.locator("mp-status .msg", { hasText: " shows " });

test.beforeEach(({ page }) => page.clock.install({ time: new Date(NOW) }));

test("the choice comes with the first layer that takes a window, and leaves with it", async ({ page }) => {
  await open(page, "?l=sst-mur&l=geocolor-east&d=2026-12-12");
  await expect(length(page)).toHaveCount(0);
  await switchLayer(page, TEN, true);
  await expect(length(page)).toBeVisible();
  await switchLayer(page, TEN, false);
  await expect(length(page)).toHaveCount(0);
});

test("choosing a length keeps the date, asks for the window and puts it in the link", async ({ page }) => {
  const asked = await open(page, "?l=ten&d=2026-12-12");
  await expect.poll(() => asked("ten")).toEqual(["2026-12-12_2026-12-12"]);
  await expect(length(page).locator("option")).toHaveText([
    "1 day",
    "2 days",
    "3 days",
    "5 days",
    "7 days",
    "10 days",
  ]);
  await length(page).selectOption("7 days");
  await expect(page.getByLabel("Date (UTC)")).toHaveValue("2026-12-12");
  await expect.poll(() => asked("ten")).toContain("2026-12-06_2026-12-12");
  await expect.poll(() => search(page)).toContain("d=2026-12-12,7d&");
  await expect(page.locator("mp-datebar button.in-range").first()).toBeVisible();

  // The arrows move the window and keep its length.
  await page.getByRole("button", { name: "Previous date" }).click();
  await expect.poll(() => asked("ten")).toContain("2026-12-05_2026-12-11");
  await expect.poll(() => search(page)).toContain("d=2026-12-11,7d&");
  await page.reload();
  await expect(length(page)).toHaveValue("7 day");
  await expect(page.getByLabel("Date (UTC)")).toHaveValue("2026-12-11");
});

test("the last 24 hours end now: 1440 minutes, not two days", async ({ page }) => {
  const asked = await open(page, "?l=recent&d=2026-12-14,3d");
  await length(page).selectOption("24 hours");
  expect((await state(page)).when).toEqual({ unit: "minute", end: "2026-12-14T12:34Z", minutes: 1440 });
  await expect.poll(() => asked("recent")).toContain("2026-12-13T12:34Z_2026-12-14T12:34Z");
  await expect.poll(() => search(page)).toContain("d=2026-12-14T12:34Z,1440m&");
  await page.getByRole("button", { name: "Hide date bar" }).click();
  await expect(page.locator("mp-datebar .pill-text")).toHaveText("24 hours to 2026-12-14 12:34");
});

test("a layer that cannot show the length says what it shows, and offers that length", async ({ page }) => {
  const asked = await open(page, "?l=ten&l=recent&d=2026-12-12");
  await length(page).selectOption("31 days");
  await expect(notice(page)).toContainText(`${TEN} shows 10 days, not 31 days.`);
  await expect.poll(() => asked("ten")).toContain("2026-12-03_2026-12-12");
  await expect.poll(() => asked("recent")).toContain("2026-11-12_2026-12-12");
  await notice(page).getByRole("button", { name: "Use 10 days" }).click();
  await expect(notice(page)).toHaveCount(0);
  await expect(length(page)).toHaveValue("10 day");
  await expect.poll(() => asked("recent")).toContain("2026-12-03_2026-12-12");
});

test("the notice pushes no error out, and is not lost among errors itself", async ({ page }) => {
  const broken = [0, 1, 2, 3].map((n) => ({
    ...layer(`broken${n}`, `Broken ${n}`, {}),
    source: { type: "kml", url: `https://sampleserver6.arcgisonline.com/broken${n}.kml`, format: "kml" },
  }));
  await prepare(page);
  await page.route(/broken\d\.kml/, (r) =>
    r.fulfill({ status: 500, headers: { "access-control-allow-origin": "*" }, body: "" }),
  );
  await editLayers(page, "imagery", (layers) => layers.push(...broken));
  const all = `?${broken.map((b) => `l=${b.id}`).join("&")}&l=ten`;
  const errors = page.locator("mp-status .msg.error");
  await open(page, `${all}&d=2026-12-12`);
  // With the message that the fifth layer loads, these are all that the list holds.
  await expect(errors).toHaveCount(4);
  await length(page).selectOption("10 days");
  await expect(notice(page)).toHaveCount(0);
  await openApp(page, `${all}&d=2026-12-12,31d`);
  await expect(notice(page)).toContainText(`${TEN} shows 10 days, not 31 days.`);
  await expect(errors).toHaveCount(4);
  await expect(notice(page)).toBeVisible();
});

test("a layer that shows less says so on its card too, also once the notice is dismissed", async ({
  page,
}) => {
  await open(page, "?l=sst-mur&l=ten&l=recent&d=2026-12-12,31d");
  await notice(page).getByRole("button", { name: "Dismiss" }).click();
  const card = await openOnTheMap(page);
  const badge = (title: string) => card.locator("li", { hasText: title }).locator(".badge");
  await expect(badge(TEN)).toHaveText("2026-12-03 to 2026-12-12");
  await expect(badge("Sea surface temperature, daily 1 km")).toHaveText("2026-12-12");
  await expect(badge(RECENT)).toHaveCount(0);
});

test("the badge of a pinned layer names what it shows, not what its link asks for", async ({ page }) => {
  await open(page, "?l=sst-mur:d=2026-12-10,7d&l=ten:d=2026-12-10,31d&d=2026-12-12");
  const card = await openOnTheMap(page);
  await expect(card.locator(".badge")).toHaveText(["2026-12-01 to 2026-12-10", "2026-12-10"]);
});

test("a layer of single days beside it shows the last one, and stays while only the length changes", async ({
  page,
}) => {
  const urls = await prepare(page);
  await open(page, "?l=sst-mur&l=ten&d=2026-12-12");
  const days = () => [
    ...new Set(urls.flatMap((u) => /Surface_Temperature\/default\/([\d-]+)\//.exec(u)?.[1] ?? [])),
  ];
  await expect.poll(days).toEqual(["2026-12-12"]);
  await length(page).selectOption("5 days");
  await page.getByRole("button", { name: "Previous date" }).click();
  await expect.poll(days).toEqual(["2026-12-12", "2026-12-11"]);
  await expect(notice(page)).toHaveCount(0);
});

for (const width of [390, 320])
  test(`the choice fits a ${width} px wide screen beside hours and minutes`, async ({ page }) => {
    await page.setViewportSize({ width, height: 780 });
    await open(page, "?l=recent&l=geocolor-east&d=2026-12-14T12:00Z,1440m");
    for (const label of ["Hour (UTC)", "Minute (UTC)", "Length", "Previous date", "Next date"]) {
      const b = (await page.getByLabel(label, { exact: true }).boundingBox())!;
      expect(b.x, label).toBeGreaterThanOrEqual(0);
      expect(b.x + b.width, label).toBeLessThanOrEqual(width);
      expect(b.height, label).toBeGreaterThanOrEqual(width < 768 ? 40 - 0.5 : 24);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  });

for (const colorScheme of ["light", "dark"] as const)
  test(`the choice and the notice pass axe (${colorScheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await open(page, "?l=ten&d=2026-12-12,31d");
    await expect(notice(page)).toBeVisible();
    await expect(length(page)).toBeVisible();
    const found = await new AxeBuilder({ page })
      .include("mp-app")
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(found.violations.filter((v) => ["serious", "critical"].includes(v.impact ?? ""))).toEqual([]);
  });
