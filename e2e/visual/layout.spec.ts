// Nothing covers a control, and nothing sticks out of the portal, at any width. The layout follows the portal's own
// box, so each width is tried as a whole page and as a box in the corner of a wide one.
import { expect, test, type Locator, type Page } from "@playwright/test";
import type { AppContext } from "../../src/index";
import { boxes, controls, scrollingGlass } from "./page";
import { noData, openPanel, openScene, REPORT, status, WINDOW } from "./scenes";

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

async function expectClear(page: Page, when: string, least = 9) {
  const all = await controls(page);
  expect(all.length, `${when}: controls on screen`).toBeGreaterThanOrEqual(least);
  expect(
    all.filter((c) => c.coveredBy).map((c) => `${c.name} is under ${c.coveredBy}`),
    `${when}: covered controls`,
  ).toEqual([]);
  expect(
    all.filter((c) => c.outside > 0).map((c) => `${c.name} by ${c.outside}px`),
    `${when}: controls outside the portal`,
  ).toEqual([]);
  expect(
    all.filter((c) => c.lost).map((c) => `${c.name} is ${c.lost}`),
    `${when}: controls that cannot be brought into view`,
  ).toEqual([]);
  expect(await scrollingGlass(page), `${when}: glass that scrolls away`).toEqual([]);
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

// The date bar with all that it can hold, and the message of a layer that shows less than it is asked for.
for (const [name, [width, height], box] of SIZES)
  test(`the length of the window has its place in ${name}`, async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("mp.tour.v1", "1"));
    await page.setViewportSize({ width, height });
    await openScene(page, { ...WINDOW, ...(box ? { box } : {}) });
    await page.keyboard.press("Escape"); // a wide portal starts with its panel open
    await WINDOW.show(page);
    await expectClear(page, "no panel open");
    const [prev, next] = await Promise.all(
      ["Previous date", "Next date"].map((label) => page.getByLabel(label, { exact: true }).boundingBox()),
    );
    expect(next!.y, "both arrows are on the row of the date").toBeCloseTo(prev!.y, 0);
    await openPanel(page, "Layers");
    const button = page.locator("mp-status").getByRole("button", { name: "Use 24 hours" });
    await expect(button).toBeVisible();
    await expectClear(page, "Layers open");
    const { "mp-app .drawer": panel, "mp-status .msg": message } = await boxes(page, SURFACES);
    const apart = Math.max(message!.y - (panel!.y + panel!.height), message!.x - (panel!.x + panel!.width));
    expect(apart, "gap between the panel and the message").toBeGreaterThanOrEqual(6);
    await button.click();
    await expect(page.locator("mp-status .msg")).toHaveCount(0);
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
      await clearMessages(page);
      await page.keyboard.press("Escape");
    }
  });

/** Every control in here can be pressed, if need be after scrolling to it. (A trial does all of a click but the press.) */
async function expectPressable(area: Locator, least: number, when = "") {
  const all = await area
    .locator("button:enabled, a[href], input, select, summary")
    .filter({ visible: true })
    .all();
  expect(all.length, `${when}: controls`).toBeGreaterThanOrEqual(least);
  for (const control of all) await control.click({ trial: true, timeout: 2000 });
}

/**
 * Portals with too little height for everything: 400% and 200% zoom, phones on their side, a box in a page, a low
 * window. A failure is always there, with its text and its buttons; then what the user opened; the rest gives way, and
 * is there again when there is room.
 */
const LOW = [
  [320, 256],
  [400, 300],
  [568, 232],
  [640, 360],
  [667, 331],
  [740, 340],
  [844, 390],
  [1280, 400],
  [320, 568],
] as const;
const VISITS = {
  "nothing else": {},
  "a site notice": { notices: [{ ...NOTICE, dismissible: false }] },
  "a site notice and the tour offer": { notices: [NOTICE], offer: true },
};

const clearMessages = (page: Page) =>
  page.evaluate(() => {
    const { status } = (window as unknown as { __mp: AppContext }).__mp;
    for (const m of status.list()) status.clear(m.id);
  });

/** Nothing is shown in part: a surface is there with all of its height, or it scrolls and shows a fair piece. */
const inPart = (page: Page) =>
  page.evaluate((selectors) => {
    const out: string[] = [];
    const walk = (root: ParentNode) => {
      for (const el of root.querySelectorAll<HTMLElement>("*")) {
        if (el.shadowRoot) walk(el.shadowRoot);
        const host = (el.getRootNode() as Partial<ShadowRoot>).host?.localName;
        const name = selectors.find((s) => {
          const [first = "", last] = s.split(" ");
          return last ? host === first && el.matches(last) : el.matches(first);
        });
        if (!name || !el.checkVisibility()) continue;
        const { height } = el.getBoundingClientRect();
        const inside = [...el.querySelectorAll<HTMLElement>("*")].filter((e) => {
          const { overflowY } = getComputedStyle(e);
          return /auto|scroll/.test(overflowY) && e.scrollHeight > e.clientHeight + 1;
        });
        if (height < 20) out.push(`${name} is ${Math.round(height)}px high`);
        for (const e of inside) if (e.clientHeight < 40) out.push(`${name} scrolls in ${e.clientHeight}px`);
      }
    };
    walk(document);
    return out;
  }, SURFACES);

async function expectFailure(page: Page, when: string) {
  const message = page.locator("mp-status .msg.error");
  const whole = (await message.boundingBox())!;
  expect(whole.height, `${when}: height of the message`).toBeGreaterThan(35);
  const { "mp-status .msg.error": seen } = await boxes(page, ["mp-status .msg.error"]);
  expect(seen?.height ?? 0, `${when}: what is seen of the message`).toBeGreaterThan(whole.height - 1);
  await expectPressable(page.locator("mp-status"), 2, when);
}

const bell = (page: Page) => page.getByRole("button", { name: "Site notices" });

const lowPortal = (width: number, height: number, visit: keyof typeof VISITS) =>
  test(`${width} x ${height} with ${visit}: a failure stays, and what is open`, async ({ page }) => {
    const { notices, offer }: { notices?: object[]; offer?: boolean } = VISITS[visit];
    if (!offer) await page.addInitScript(() => localStorage.setItem("mp.tour.v1", "1"));
    await page.setViewportSize({ width, height });
    await openScene(page, { layers: DATA, ...(notices ? { notices } : {}) });
    const drawer = page.locator("mp-app .drawer");
    await page.keyboard.press("Escape"); // a wide portal starts with its panel open
    await expect(drawer).toBeHidden();
    const before = Object.keys(await boxes(page, SURFACES));
    // With nothing said and nothing open, all that can be used is there: a site notice may be there for days.
    expect(before).toEqual(
      expect.arrayContaining(["mp-app .groups", "mp-map-tools .tools", "mp-legend .legend"]),
    );
    expect(before.some((s) => s.startsWith("mp-datebar"))).toBe(true);
    if (notices && !before.includes("mp-notices .card")) await expectNotice(page);
    else await expect(bell(page)).toBeHidden();
    for (const open of ["nothing", "Layers", "legend", "date bar"]) {
      if (open === "Layers") {
        await openPanel(page, "Layers");
        await status(page, FAILED);
        await expect(bell(page), "a notice has no place beside a panel").toBeHidden();
        await clearMessages(page);
      }
      const legend = page.getByRole("button", { name: /^Legend \(/ });
      if (open === "legend") await legend.click();
      const pill = page.getByRole("button", { name: /show date bar/ });
      if (open === "date bar" && (await pill.isVisible())) await pill.click();
      for (const said of [[], ["no data"], ["error"], ["no data", "error"], ["loading", "error"]]) {
        const when = `${open} open, ${said.join(" and ") || "no message"}`;
        if (said.includes("no data")) await noData(page, false);
        if (said.includes("loading"))
          await status(page, { level: "busy", text: "Loading Sea level anomaly" });
        if (said.includes("error")) await status(page, FAILED);
        await expectClear(page, when, 4);
        expect(await inPart(page), when).toEqual([]);
        if (said.includes("error")) await expectFailure(page, when);
        if (open === "Layers") {
          const { "mp-app .drawer": box } = await boxes(page, ["mp-app .drawer"]);
          expect(box!.height, `${when}: height of the panel`).toBeGreaterThanOrEqual(88);
          await expect(page.getByRole("button", { name: "Close panel" }), when).toBeInViewport({ ratio: 1 });
        }
        if (open === "legend") {
          const { "mp-legend .legend": box } = await boxes(page, ["mp-legend .legend"]);
          expect(box?.height, `${when}: height of the legend`).toBeGreaterThanOrEqual(80);
        }
        await clearMessages(page);
      }
      if (open === "Layers") await page.keyboard.press("Escape");
      if (open === "legend") await legend.click();
    }
    const hide = page.getByRole("button", { name: "Hide date bar" });
    if (height <= 420) await hide.click();
    await expect.poll(async () => Object.keys(await boxes(page, SURFACES))).toEqual(before);
  });

/** A site notice that has no room opens from its button, whole or scrolling, and closes with it. */
async function expectNotice(page: Page) {
  await bell(page).click();
  await expect(bell(page)).toHaveAttribute("aria-expanded", "true");
  await expect(bell(page)).toBeInViewport({ ratio: 1 });
  await expectClear(page, "the site notice open", 4);
  expect(await inPart(page), "the site notice open").toEqual([]);
  const text = page.locator("mp-notices").getByText("Some layers may answer slowly.");
  await text.scrollIntoViewIfNeeded();
  await expect(text).toBeInViewport({ ratio: 1 });
  await bell(page).click();
  await expect(page.locator("mp-notices .card")).toBeHidden();
}

/** Beside a failure too, and the failure stays whole. */
const noticeAndFailure = (width: number, height: number) =>
  test(`${width} x ${height}: a site notice opens and closes beside a failure`, async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("mp.tour.v1", "1"));
    await page.setViewportSize({ width, height });
    await openScene(page, { layers: DATA, ...VISITS["a site notice"] });
    await status(page, FAILED);
    await expectFailure(page, "before");
    await expectNotice(page);
    await bell(page).click();
    await expectFailure(page, "the site notice open");
    // With room for everything it needs no button.
    await page.mouse.move(0, 0); // off the message, which would stay where it is
    await page.setViewportSize({ width, height: 700 });
    await expect(bell(page)).toBeHidden();
    await expect(page.locator("mp-notices .card")).toBeVisible();
    await page.setViewportSize({ width, height });
    await expect(bell(page)).toHaveAttribute("aria-expanded", "false");
  });

// The mouse rests on a message, which keeps its place. What the user opens with the keyboard counts for more.
test("the mouse on a message keeps nothing from opening at 320 x 256", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("mp.tour.v1", "1"));
  await page.setViewportSize({ width: 320, height: 256 });
  await openScene(page, { layers: DATA, ...VISITS["a site notice"] });
  await status(page, { level: "info", text: "Cities shows 24 hours, not 3 days.", action: 1 });
  await page.locator("mp-status").getByRole("button", { name: "Dismiss" }).hover();
  await bell(page).focus();
  await page.keyboard.press("Enter");
  await expect(bell(page)).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator("mp-notices .card")).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(page.locator("mp-notices .card")).toBeHidden();
  await page.getByRole("button", { name: /show date bar/ }).focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("mp-datebar .bar")).toBeVisible();
  await expect(page.locator("mp-datebar")).toBeFocused();
});
for (const [width, height] of [
  [568, 232],
  [640, 264],
] as const)
  test(`an open date bar stays for a failure while the mouse is on a message at ${width} x ${height}`, async ({
    page,
  }) => {
    await page.addInitScript(() => localStorage.setItem("mp.tour.v1", "1"));
    await page.setViewportSize({ width, height });
    await openScene(page, { layers: DATA });
    await status(page, { level: "info", text: "Cities shows 24 hours, not 3 days.", action: 1 });
    await page.locator("mp-status").getByRole("button", { name: "Dismiss" }).hover();
    const pill = page.getByRole("button", { name: /show date bar/ });
    if (await pill.isVisible()) {
      await pill.focus();
      await page.keyboard.press("Enter");
    }
    const bar = page.locator("mp-datebar .bar");
    await expect(bar).toBeVisible();
    await status(page, FAILED);
    await expect(bar).toBeVisible();
  });

test("the bell says that it is open only when the notice is there", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("mp.tour.v1", "1"));
  await page.setViewportSize({ width: 320, height: 225 });
  await openScene(page, { layers: DATA, ...VISITS["a site notice"] });
  await status(page, FAILED);
  const card = page.locator("mp-notices .card");
  await bell(page).click();
  await expect(card, "no room beside the failure").toBeHidden();
  await expect(bell(page)).toHaveAttribute("aria-expanded", "false");
  await page.mouse.move(0, 0);
  await clearMessages(page);
  await expect(card).toBeVisible();
  await expect(bell(page)).toHaveAttribute("aria-expanded", "true");
  const cut = await page
    .locator("mp-notices .stack")
    .evaluate((e: HTMLElement) => e.scrollHeight - e.clientHeight);
  expect(cut, "px of the notice out of view: the legend and the tools go before it shrinks").toBeLessThan(2);
  await bell(page).click();
  await expect(card).toBeHidden();
  await expect(bell(page)).toHaveAttribute("aria-expanded", "false");
});

const VISIT_NAMES = Object.keys(VISITS) as (keyof typeof VISITS)[];
for (const [width, height] of LOW) for (const visit of VISIT_NAMES) lowPortal(width, height, visit);

noticeAndFailure(320, 256);
noticeAndFailure(568, 232);

// A finger needs higher buttons, and so do the credits.
test.describe("with touch", () => {
  test.use({ hasTouch: true });
  for (const [width, height] of [
    [320, 256],
    [568, 232],
    [640, 264],
    [667, 331],
    [844, 390],
  ] as const)
    for (const visit of VISIT_NAMES.slice(0, 2)) lowPortal(width, height, visit);
  noticeAndFailure(320, 256);
});

// 320 x 256 is what is left of a window of 1280 x 1024 at 400% zoom (WCAG 1.4.10).
for (const [width, height] of [
  [320, 256],
  [667, 331],
  [844, 340],
  [900, 440],
  [900, 510],
  [390, 510],
] as const)
  test(`everything in every panel can be pressed in a page of ${width} x ${height}`, async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("mp.tour.v1", "1"));
    await page.setViewportSize({ width, height });
    await openScene(page, { layers: DATA });
    // The title and its cross stay where they are, however far the panel scrolls; also when it opens further down.
    const cross = page.getByRole("button", { name: "Close panel" });
    await openPanel(page, "Active layers", "Layers");
    await expect(
      page.locator("mp-active-section").getByRole("button", { name: /^On the map/ }),
    ).toBeInViewport({ ratio: 0.9 });
    await expect(cross).toBeInViewport({ ratio: 1 });
    await page.locator("mp-app .drawer-body").evaluate((e) => e.scrollTo(0, 10_000));
    await expect(cross).toBeInViewport({ ratio: 1 });
    await cross.click();
    for (const [panel, least] of [
      ["Layers", 20],
      ["Toolkit", 4],
      ["Basemaps", 4],
      ["Download", 1],
      ["My data", 4],
      ["Help", 7],
    ] as const) {
      await openPanel(page, panel);
      await expectPressable(page.locator("mp-app .drawer"), least, panel);
      if (panel === "Layers") {
        await status(page, FAILED);
        await expectFailure(page, "Layers open");
        await expectPressable(page.locator("mp-app .drawer"), least, "Layers, with a failure");
        await clearMessages(page);
        // With both of its lists open.
        await page
          .locator("mp-active-section")
          .getByRole("button", { name: /^On the map/ })
          .click();
        await expectClear(page, "On the map open", 4);
        expect(await inPart(page), "On the map open").toEqual([]);
        await expectPressable(page.locator("mp-app .drawer"), least + 12, "On the map open");
      }
      await page.keyboard.press("Escape");
    }
  });

// What scrolls clips what sticks out of it, and a focus ring does.
for (const [width, height] of [
  [320, 256],
  [667, 331],
  [740, 340],
  [390, 740],
  [1280, 800],
] as const)
  test(`the focus ring of the first control in a panel is whole at ${width} x ${height}`, async ({
    page,
  }) => {
    await page.addInitScript(() => localStorage.setItem("mp.tour.v1", "1"));
    await page.setViewportSize({ width, height });
    await openScene(page, { layers: DATA });
    const cut: Record<string, number> = {};
    for (const panel of ["Layers", "Toolkit", "Basemaps", "Download", "My data", "Help"]) {
      await openPanel(page, panel);
      await page.getByRole("button", { name: "Close panel" }).focus();
      await page.keyboard.press("Tab");
      const over = await page.locator("mp-app .drawer-body").evaluate((body) => {
        let at = document.activeElement;
        while (at?.shadowRoot?.activeElement) at = at.shadowRoot.activeElement;
        const { outlineStyle, outlineWidth, outlineOffset } = getComputedStyle(at!);
        if (outlineStyle === "none") return 99; // no ring at all
        const ring = parseFloat(outlineWidth) + parseFloat(outlineOffset);
        return body.getBoundingClientRect().top - (at!.getBoundingClientRect().top - ring);
      });
      if (over > 0.5) cut[panel] = over;
      await page.keyboard.press("Escape");
    }
    expect(cut, "px of the ring that are cut off").toEqual({});
  });

for (const [width, height] of LOW)
  test(`the date bar and a message share a page of ${width} x ${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.addInitScript(() => localStorage.setItem("mp.tour.v1", "1"));
    await openScene(page, WINDOW);
    await page.keyboard.press("Escape");
    const message = page.locator("mp-status");
    const bar = page.locator("mp-datebar");
    await expectClear(page, "date bar as it starts");
    await expectPressable(message, 2);
    await expectPressable(bar, 1);
    await WINDOW.show(page);
    await expectClear(page, "all of the date bar", 4);
    await expectPressable(message, 2);
    await expectPressable(bar, 10);
  });

for (const width of [768, 1280])
  test(`the legend ends where everything ends in a page of ${width}px, however long its lines`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.addInitScript(() => localStorage.setItem("mp.tour.v1", "1"));
    await openScene(page, { layers: `${DATA}&l=hourly` });
    const legend = page.locator("mp-legend .legend");
    const right = async () => {
      const box = (await legend.boundingBox())!;
      return box.x + box.width;
    };
    const zoom = (await page.locator(".ol-zoom").boundingBox())!;
    expect(await right()).toBeCloseTo(zoom.x + zoom.width, 0);
    await legend.getByRole("button", { name: /^Legend \(/ }).click();
    expect(await right()).toBeCloseTo(zoom.x + zoom.width, 0);
    await page
      .locator("mp-legend .rows > li")
      .first()
      .evaluate((e) => e.append("A note that goes on, and on, and on. ".repeat(6)));
    expect(await right()).toBeCloseTo(zoom.x + zoom.width, 0);
  });

for (const [width, height] of [
  [320, 256],
  [400, 740],
  [1280, 720],
] as const)
  test(`five failures at once in a page of ${width} x ${height}: each can be read and pressed`, async ({
    page,
  }) => {
    await page.addInitScript(() => localStorage.setItem("mp.tour.v1", "1"));
    await page.setViewportSize({ width, height });
    await openScene(page, { layers: DATA });
    await page.keyboard.press("Escape");
    const all = ["rivers", "lakes", "roads", "ports", "ferries"]; // as many as the portal keeps;
    for (const name of all) await status(page, { ...FAILED, text: `${name}: no answer (HTTP 503).` });
    await expect(page.locator("mp-status .msg")).toHaveCount(all.length);
    await expectClear(page, "five failures", 4);
    await expectPressable(page.locator("mp-status"), 2 * all.length);
    for (const name of all) {
      const text = page.locator("mp-status").getByText(name);
      await text.scrollIntoViewIfNeeded();
      await expect(text).toBeInViewport({ ratio: 1 });
    }
    // They leave a part of the map, and the way to everything else.
    expect(await page.locator("mp-status .list").evaluate((e) => e.clientHeight)).toBeLessThan(height * 0.62);
    await expectPressable(page.locator("mp-app .rail"), 7);
  });

test("the legend that the user opens stays open in a low portal", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 256 });
  await page.addInitScript(() => localStorage.setItem("mp.tour.v1", "1"));
  await openScene(page, { layers: DATA });
  await page.getByRole("button", { name: /^Legend \(/ }).click();
  await expectClear(page, "legend open", 4);
  await expectPressable(page.locator("mp-legend"), 6);
  await status(page, FAILED);
  await expectClear(page, "legend open, error", 4);
  await expectFailure(page, "legend open");
});

test("trying out the room neither moves nor scrolls what stays", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("mp.tour.v1", "1"));
  await page.setViewportSize({ width: 320, height: 300 });
  await openScene(page, { layers: DATA });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await noData(page);
  const notice = page.locator("mp-nodata-notice .notice");
  await expect(notice).toHaveClass(/seen/);
  const moving = () =>
    notice.evaluate(
      (e) => e.getAnimations({ subtree: true }).filter((a) => a.playState === "running").length,
    );
  await status(page, { level: "busy", text: "Loading Sea level anomaly" });
  expect(await moving()).toBe(0);
  await clearMessages(page);

  // A date bar that scrolls stays where the user scrolled it to, whatever is said.
  await page.setViewportSize({ width: 320, height: 256 });
  await page.getByRole("button", { name: /show date bar/ }).click();
  await page.locator("mp-datebar .to-toggle").click();
  await status(page, FAILED);
  const fields = page.locator("mp-datebar .fields");
  await fields.evaluate((e) => e.scrollTo(0, 1000));
  const at = await fields.evaluate((e) => e.scrollTop);
  expect(at).toBeGreaterThan(0);
  await status(page, { level: "busy", text: "Loading Sea level anomaly" });
  await expect.poll(() => fields.evaluate((e) => e.scrollTop)).toBe(at);
});

test("what somebody is using is not put aside for a failure", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("mp.tour.v1", "1"));
  await page.setViewportSize({ width: 320, height: 256 });
  await openScene(page, { layers: DATA });
  await status(page, FAILED);
  const tool = page.locator("mp-map-tools").getByRole("button").first();
  await expect(tool, "there is no room for the map tools").toBeHidden();
  await clearMessages(page);
  await tool.focus();
  await status(page, FAILED);
  await expect(tool).toBeFocused();
  await expect(tool).toBeInViewport({ ratio: 1 });
  await expectFailure(page, "a tool has the focus");
});

test("a portal that is moved to a higher place shows all that it had put aside", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("mp.tour.v1", "1"));
  await page.setViewportSize({ width: 1000, height: 800 });
  await openScene(page, { layers: DATA, box: [667, 270] });
  await status(page, FAILED);
  await noData(page);
  await expect(page.locator("mp-map-tools .tools")).toBeHidden();
  await page.evaluate(() => {
    const mount = document.getElementById("portal")!;
    const place = document.createElement("div");
    document.body.append(place);
    mount.style.blockSize = "700px";
    place.append(mount);
  });
  await expect(page.locator("mp-map-tools .tools")).toBeVisible();
  await expect(page.locator("mp-legend .legend")).toBeVisible();
  await expect(page.locator(".mp-portal .ol-zoom")).toBeVisible();
  // And it goes on looking.
  await page.locator("#portal").evaluate((e) => (e.style.blockSize = "270px"));
  await expect(page.locator("mp-map-tools .tools")).toBeHidden();
  await expectFailure(page, "moved");
});
