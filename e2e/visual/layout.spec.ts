// Nothing covers a control, and nothing sticks out of the portal, at any width. The layout follows the portal's own
// box, so each width is tried as a whole page and as a box in the corner of a wide one.
import { expect, test, type Page } from "@playwright/test";
import type { AppContext } from "../../src/index";
import { boxes, controls } from "./page";
import { noData, openPanel, openScene, REPORT, status } from "./scenes";

const DATA = "&l=sst-mur&l=level&l=cities";
const NOTICE = {
  id: "work",
  severity: "warning",
  title: "Maintenance on Tuesday",
  text: "Some layers may answer slowly.",
  dismissible: true,
};

// The first visit: the tour is offered.
test.use({ ...REPORT, storageState: { cookies: [], origins: [] } });
test.describe.configure({ mode: "parallel", retries: 0 }); // fixed pixels: a second try could only hide something

/** Everything that floats on the map. */
const SURFACES = [
  "mp-notices .card",
  "mp-app .drawer",
  "mp-app .groups",
  "mp-readout .readout",
  "mp-map-tools .tools",
  ".ol-zoom",
  ".mp-scale-metric",
  ".mp-scale-imperial",
  "mp-status .msg",
  "mp-nodata-notice .notice",
  "mp-datebar .bar",
  "mp-datebar .pill",
  "mp-legend .legend",
  "mp-legend .toggle.alone",
  "mp-attribution .line",
];

async function expectClear(page: Page, when: string) {
  const all = await controls(page);
  expect(all.length, `${when}: controls on screen`).toBeGreaterThan(8);
  expect(
    all.filter((c) => c.coveredBy).map((c) => `${c.name} is under ${c.coveredBy}`),
    `${when}: covered controls`,
  ).toEqual([]);
  expect(
    all.filter((c) => c.outside > 0).map((c) => `${c.name} by ${c.outside}px`),
    `${when}: controls outside the portal`,
  ).toEqual([]);
  const surfaces = Object.entries(await boxes(page, SURFACES));
  const overlaps = surfaces.flatMap(([a, p], i) =>
    surfaces
      .slice(i + 1)
      .filter(
        ([, q]) =>
          Math.min(p.x + p.width, q.x + q.width) - Math.max(p.x, q.x) > 1 &&
          Math.min(p.y + p.height, q.y + q.height) - Math.max(p.y, q.y) > 1,
      )
      .map(([b]) => `${a} and ${b}`),
  );
  expect(overlaps, `${when}: surfaces that overlap`).toEqual([]);
}

const SIZES: [name: string, page: [number, number], box?: [number, number]][] = [
  ...([320, 375, 440, 768, 1024, 1280, 1920] as const).map((w): [string, [number, number]] => [
    `a page ${w}px wide`,
    [w, w < 768 ? 740 : 800],
  ]),
  ...([320, 380, 440, 768] as const).map((w): [string, [number, number], [number, number]] => [
    `a portal ${w}px wide on a wide page`,
    [1600, 900],
    [w, 740],
  ]),
];

const FAILED = { level: "error", text: "World cities: the service did not answer (HTTP 503).", action: 1 };

for (const [name, [width, height], box] of SIZES)
  test(`nothing covers anything in ${name}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await openScene(page, { layers: DATA, notices: [NOTICE], ...(box ? { box } : {}) });
    const tour = page.getByRole("button", { name: "Take the tour" });
    await expect(tour).toBeVisible();
    for (const panel of ["Layers", "Help"]) {
      await openPanel(page, panel);
      await expectClear(page, `${panel} open`);
      await page.keyboard.press("Escape");
      await expect(page.locator("mp-app .drawer")).toBeHidden();
    }
    await expect(tour).toBeVisible();
    await expectClear(page, "no panel open");
    await status(page, FAILED);
    await noData(page);
    await expect(page.locator("mp-nodata-notice .notice")).toBeVisible();
    await expectClear(page, "with messages");
  });

// Turning a layer on shows "Loading …" for a moment: what is under the finger must not move away meanwhile.
for (const width of [320, 390, 768, 1280])
  test(`a message does not move the open panel in a page ${width}px wide`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await openScene(page, { layers: DATA });
    for (const panel of ["Layers", "Help"]) {
      await openPanel(page, panel);
      const header = page.locator("mp-app .drawer header");
      const before = await header.boundingBox();
      await status(page, { level: "busy", text: "Loading Sea level anomaly" });
      await status(page, FAILED);
      await noData(page);
      await expect(page.locator("mp-status .msg")).toHaveCount(2);
      await expect(page.locator("mp-nodata-notice .notice")).toBeVisible();
      expect(await header.boundingBox(), panel).toEqual(before);
      await expectClear(page, `${panel} open, with messages`);
      await page.evaluate(() => {
        const { status } = (window as unknown as { __mp: AppContext }).__mp;
        for (const m of status.list()) status.clear(m.id);
      });
      await page.keyboard.press("Escape");
    }
  });

// 400% and 200% zoom, and a phone on its side: no banner, the least there is.
for (const [width, height] of [
  [320, 256],
  [640, 360],
  [844, 390],
] as const)
  test(`nothing covers anything in a page of ${width} x ${height}`, async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("mp.tour.v1", "1"));
    await page.setViewportSize({ width, height });
    await openScene(page, { layers: DATA });
    await expectClear(page, "date bar retracted");
    await openPanel(page, "Layers");
    await expectClear(page, "Layers open");
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: /show date bar/ }).click();
    await expectClear(page, "date bar open");
  });
