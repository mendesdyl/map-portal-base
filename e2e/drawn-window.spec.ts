// What the map drew is what everything else speaks about, however far the clock has moved since.
import { expect, test, type Page } from "@playwright/test";
import { editLayers, openApp, openFrom, openOnTheMap, prepare, state } from "./helpers";
import { makePng } from "./png";

const NOW = "2026-12-14T12:34:00Z";
const CORS = { "access-control-allow-origin": "*" };
/** Something that happened in the last 24 hours of the first picture, and not in those of a later one. */
const EVENT = Date.parse("2026-12-13T18:00Z");
const minute = { min: 60, max: 1440 };
const day = { min: 1, max: 31 };
const HOURS = "The last hours";
const BOTH = "Days or hours";

const layer = (id: string, title: string, window: object) => ({
  id,
  title,
  group: "imagery",
  kind: "data",
  status: "active",
  attribution: "Test Data Office",
  source: {
    type: "gibs-wmts",
    url: `https://gibs.earthdata.nasa.gov/events/${id}/{start}_{end}/{z}/{y}/{x}.png`,
    layer: id,
    maxZoom: 7,
    colormap: "https://gibs.earthdata.nasa.gov/colormaps/v1.3/Test_Sea_Level.xml",
    time: { step: "PT10M", window },
  },
  style: {
    palette: "cmocean_balance",
    min: -0.5,
    max: 0.5,
    scale: "linear",
    sliderMin: -2,
    sliderMax: 2,
    units: "m",
  },
  downloads: [{ id: "all", label: "Everything", url: "https://files.test/events?from={start}&to={end}" }],
});

/** Opens the app with the event layers. Returns the windows that `id` was drawn for, as "start_end". */
async function open(page: Page, query: string) {
  const urls = await prepare(page);
  const something = makePng(256, () => [100, 155, 100, 255]);
  const nothing = makePng(256, () => [0, 0, 0, 0]);
  await page.route(
    (url) => url.pathname.startsWith("/events/"),
    (route) => {
      const url = route.request().url();
      urls.push(url);
      const [start = "", end = ""] = decodeURIComponent(url).split("/")[5]!.split("_");
      const has =
        EVENT > Date.parse(start) && EVENT <= Date.parse(end) + (end.includes("T") ? 0 : 86_399_999);
      return route.fulfill({ contentType: "image/png", headers: CORS, body: has ? something : nothing });
    },
  );
  await editLayers(page, "imagery", (layers) =>
    layers.push(layer("hours", HOURS, { minute }), layer("both", BOTH, { minute, day })),
  );
  await openApp(page, query);
  return (id: string) => [
    ...new Set(
      urls.filter((u) => u.includes(`/events/${id}/`)).map((u) => decodeURIComponent(u).split("/")[5]!),
    ),
  ];
}

/** What the popup says about the layer after a click on the map. */
async function clickedRow(page: Page, title: string): Promise<string> {
  await page.keyboard.press("Escape");
  const box = (await page.locator("#map").boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2 - 40);
  const row = page.getByRole("dialog", { name: /Details at/ }).locator("li", { hasText: title });
  await expect(row).not.toContainText("Loading");
  const text = (await row.innerText()).replace(/\s+/g, " ");
  await page.keyboard.press("Escape");
  return text;
}
const search = (page: Page) => decodeURIComponent(new URL(page.url()).search);

for (const [what, later] of [
  ["a step", "2026-12-14T12:47:00Z"],
  ["midnight UTC", "2026-12-15T00:10:00Z"],
] as const) {
  test(`over ${what}: a layer of minutes under days that end today`, async ({ page }) => {
    const drawn = await open(page, "?v=-68,38,5&l=hours&d=2026-12-14,3d");
    const first = "2026-12-13T12:30Z_2026-12-14T12:30Z";
    await expect.poll(() => drawn("hours")).toEqual([first]);
    const before = await clickedRow(page, HOURS);
    expect(before).toContain("24 hours to 2026-12-14 12:30 UTC");
    expect(before).toMatch(/about -?\d/);

    await page.clock.setSystemTime(new Date(later));
    expect(await clickedRow(page, HOURS)).toBe(before);
    const card = await openOnTheMap(page);
    await card.getByRole("button", { name: `Download data: ${HOURS}` }).click();
    await expect(page.getByLabel("Everything URL")).toHaveText(
      "https://files.test/events?from=2026-12-13T12:30Z&to=2026-12-14T12:30Z",
    );
    await page.keyboard.press("Escape");
    await card.getByRole("button", { name: `Add to study layers: ${HOURS}` }).click();
    await expect.poll(() => search(page)).toContain("l=hours:d=2026-12-14T1230Z,1440m");
    await expect(card.locator(".badge").first()).toHaveText("24 hours to 2026-12-14 12:30 UTC");
    expect(drawn("hours"), "nothing was asked for another window").toEqual([first]);
  });

  test(`over ${what}: a layer of days or minutes`, async ({ page }) => {
    const drawn = await open(page, "?v=-68,38,5&l=both&d=2026-12-14,3d");
    await expect.poll(() => drawn("both")).toEqual(["2026-12-12_2026-12-14"]);
    const before = await clickedRow(page, BOTH);
    expect(before).toContain("2026-12-12 to 2026-12-14");
    await page.clock.setSystemTime(new Date(later));
    expect(await clickedRow(page, BOTH)).toBe(before);

    // The last 24 hours, chosen by hand, stay the ones that were chosen.
    await page.getByLabel("Length", { exact: true }).selectOption("24 hours");
    await expect.poll(() => drawn("both").length).toBe(2);
    const chosen = await clickedRow(page, BOTH);
    await page.clock.setSystemTime(new Date(Date.parse(later) + 60 * 60_000));
    expect(await clickedRow(page, BOTH)).toBe(chosen);
    expect(drawn("both")).toHaveLength(2);
  });
}

test("a day that goes on: a layer of minutes says that it shows the last 24 hours instead", async ({
  page,
}) => {
  const drawn = await open(page, "?v=-68,38,5&l=sst-mur&l=hours&d=2026-12-13");
  await expect.poll(() => drawn("hours")).toEqual(["2026-12-12T23:59Z_2026-12-13T23:59Z"]);
  const notice = page.locator("mp-status .msg", { hasText: " shows " });
  const expectBadge = async (texts: string[]) => {
    const card = await openOnTheMap(page);
    await expect(card.locator("li", { hasText: HOURS }).locator(".badge")).toHaveText(texts);
    await page.keyboard.press("Escape"); // the drawer covers the date bar on phones
  };
  await expectBadge([]);
  await expect(notice).toHaveCount(0);

  await page.getByRole("button", { name: "Next date" }).click();
  await expect.poll(() => drawn("hours")).toContain("2026-12-13T12:30Z_2026-12-14T12:30Z");
  expect((await state(page)).when).toEqual({ unit: "day", end: "2026-12-14", days: 1 });
  await expectBadge(["24 hours to 2026-12-14 12:30 UTC"]);
  await expect(notice).toContainText(`${HOURS} shows 24 hours to 2026-12-14 12:30 UTC, not 1 day.`);
  const legend = page.locator("mp-legend");
  await legend.locator(".toggle").first().click();
  await expect(legend.locator(".badge")).toHaveText(["24 hours to 2026-12-14 12:30 UTC"]);
  await legend.locator(".toggle").first().click();

  // Hours later the map still shows the same, and so do the popup and the card.
  await page.clock.setSystemTime(new Date("2026-12-14T20:00:00Z"));
  expect(await clickedRow(page, HOURS)).toContain("24 hours to 2026-12-14 12:30 UTC");
  await expectBadge(["24 hours to 2026-12-14 12:30 UTC"]);

  await notice.getByRole("button", { name: "Use 24 hours" }).click();
  await expect.poll(() => drawn("hours")).toContain("2026-12-13T20:00Z_2026-12-14T20:00Z");
  await expectBadge([]);
  await expect(notice).toHaveCount(0);
});

test("when a later choice draws the layer again, all of them move along", async ({ page }) => {
  const drawn = await open(page, "?v=-68,38,5&l=hours&d=2026-12-14,3d");
  await expect.poll(() => drawn("hours")).toHaveLength(1);
  await page.clock.setSystemTime(new Date("2026-12-14T20:07:00Z"));
  await openFrom(page);
  await page.getByLabel("From", { exact: true }).fill("2026-12-10");
  await page.getByLabel("From", { exact: true }).dispatchEvent("change");
  await expect.poll(() => drawn("hours")).toContain("2026-12-13T20:00Z_2026-12-14T20:00Z");
  const row = await clickedRow(page, HOURS);
  expect(row).toContain("24 hours to 2026-12-14 20:00 UTC");
  expect(row).not.toMatch(/about -?\d/); // what happened at 18:00 is no longer on the map either
  const card = await openOnTheMap(page);
  await card.getByRole("button", { name: `Add to study layers: ${HOURS}` }).click();
  await expect.poll(() => search(page)).toContain("l=hours:d=2026-12-14T2000Z,1440m");
});

test.beforeEach(({ page }) => page.clock.install({ time: new Date(NOW) }));
