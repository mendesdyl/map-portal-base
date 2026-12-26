// A message that comes or goes never changes what somebody is about to press: the button with the focus stays that
// button, and the one under the pointer stays where it is.
import { expect, test, type Page } from "@playwright/test";
import type { AppContext } from "../src/index";
import { noData, openPanel, openScene, status, WINDOW } from "./visual/scenes";

type Page_ = { __mp: AppContext; __ran: string[] };

/** A layer that failed. Pressing its button is written down. */
const fails = (page: Page, name: string, uid?: string) =>
  page.evaluate(
    ([name, uid]) => {
      const w = window as unknown as Page_;
      w.__ran ??= [];
      w.__mp.status.push({
        level: "error",
        text: `${name}: the service did not answer (HTTP 503).`,
        action: { label: "Try again", run: () => void w.__ran.push(name) },
        ...(uid ? { uid } : {}),
      });
    },
    [name, uid] as const,
  );
const loads = (page: Page, name: string) =>
  status(page, { level: "busy", text: `Loading ${name}`, uid: name });
const loaded = (page: Page, name: string) =>
  page.evaluate((uid) => (window as unknown as Page_).__mp.status.clearFor(uid), name);
const ran = (page: Page) => page.evaluate(() => (window as unknown as Page_).__ran);
const texts = (page: Page) => page.locator("mp-status .msg").filter({ visible: true }).allInnerTexts();
/** The first words of each, in the order of the page. */
const order = async (page: Page) => (await texts(page)).map((t) => /\w+/.exec(t)?.[0]);

/** "Recent: shows 24 hours to 2026-12-14 …, not 3 days", with "Use 24 hours" and Dismiss. */
async function openWithMessage(page: Page) {
  await page.addInitScript(() => localStorage.setItem("mp.tour.v1", "1"));
  await openScene(page, WINDOW);
  await page.keyboard.press("Escape"); // a wide portal starts with its panel open
  const message = page.locator("mp-status .msg", {
    hasText: / shows 24 hours to 2026-12-14 .+, not 3 days\./,
  });
  await expect(message).toBeVisible();
  return message;
}
for (const [button, pressed] of [
  ["Use 24 hours", "uses 24 hours"],
  ["Dismiss", "dismisses its own message"],
] as const)
  test(`${button} has the focus, a failure arrives, and Enter ${pressed}`, async ({ page }) => {
    const message = await openWithMessage(page);
    const control = message.getByRole("button", { name: button });
    await control.focus();
    await fails(page, "Cities");
    await expect(page.locator("mp-status .msg.error")).toBeVisible();
    await expect(control).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(message).toHaveCount(0);
    await expect(page.locator("mp-status .msg.error")).toBeVisible();
    expect(await ran(page), "Try again was not pressed").toEqual([]);
    const threeDays = () => new URL(page.url()).searchParams.get("d")?.endsWith(",3d");
    await expect.poll(threeDays, "the window is still three days").toBe(button === "Dismiss");
  });

// In a narrow portal with an open panel the messages stand on its lower edge, and new ones come above.
for (const [name, width, height, panel] of [
  ["a low page", 1000, 330, ""],
  ["a narrow page with a panel open", 420, 740, "Layers"],
] as const)
  test(`the focus stays when messages come, go and change in ${name}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await openScene(page); // without data, which would have messages of its own
    if (panel) await openPanel(page, panel);
    await loads(page, "roads");
    await loads(page, "rivers");
    await fails(page, "Cities");
    const mine = page
      .locator("mp-status .msg", { hasText: "Cities" })
      .getByRole("button", { name: "Try again" });
    await mine.focus();
    await fails(page, "Roads", "roads"); // in the place of "Loading roads"
    await expect(mine).toBeFocused();
    await loaded(page, "rivers");
    for (const name of ["Lakes", "Ports"]) await fails(page, name);
    await expect(mine).toBeFocused();
    await page.keyboard.press("Enter");
    expect(await ran(page)).toEqual(["Cities"]);
  });

const SIZES: [name: string, width: number, height: number, panel?: string][] = [
  ["a wide page", 1280, 800],
  ["a page as high as a phone on its side", 740, 340],
  ["a small page", 667, 331],
  ["a wide and low page", 1000, 300],
  ["400% zoom", 320, 256],
  ["a narrow page with a panel open", 420, 740, "Layers"],
  ["a small page with a panel open", 667, 331, "Layers"],
];
for (const [name, width, height, panel] of SIZES)
  test(`the message under the mouse stays under it in ${name}`, async ({ page, hasTouch }) => {
    test.skip(Boolean(hasTouch), "with a mouse");
    await page.addInitScript(() => localStorage.setItem("mp.tour.v1", "1"));
    await page.setViewportSize({ width, height });
    await openScene(page, { layers: "&l=sst-mur&l=level&l=cities" });
    await page.keyboard.press("Escape");
    if (panel) await openPanel(page, panel);
    await loads(page, "roads");
    await status(page, { level: "info", text: "Cities shows 24 hours, not 3 days.", action: 1 });
    const cities = page.locator("mp-status .msg", { hasText: "Cities" });
    const dismiss = cities.getByRole("button", { name: "Dismiss" });
    await dismiss.hover();
    const before = (await dismiss.boundingBox())!;
    const stays = async (when: string) => {
      const now = (await dismiss.boundingBox())!;
      expect(Math.abs(now.y - before.y), `${when}: moved by`).toBeLessThanOrEqual(1);
      expect(Math.abs(now.x - before.x), `${when}: moved aside by`).toBeLessThanOrEqual(1);
    };
    await loaded(page, "roads");
    await stays("the message above it went");
    await fails(page, "Lakes");
    await stays("another failure came");
    await noData(page, false);
    await stays("a layer has no data");
    // A click where the pointer is.
    await page.mouse.down();
    await fails(page, "Ports");
    await stays("yet another while the button is pressed");
    await page.mouse.up();
    await expect(cities).toHaveCount(0);
    await expect(page.locator("mp-status .msg", { hasText: "Lakes" })).toHaveCount(1);
    expect(await ran(page)).toEqual([]);
    // Nothing is kept for the pointer once it is elsewhere.
    await page.mouse.move(width / 2, 1);
    expect(await order(page)).toEqual(["Lakes", "Ports"]);
    const list = page.locator("mp-status .list");
    const spare = await list.evaluate((e) => {
      const all = [...e.children].map((m) => m.getBoundingClientRect());
      return e.scrollHeight - all.reduce((sum, r) => sum + r.height + 6, -6);
    });
    expect(Math.abs(spare), "empty places").toBeLessThanOrEqual(1);
  });

test("messages stand in the order in which they came, and failures first only where they have to scroll", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openScene(page); // without data that would load again with each new size
  await page.keyboard.press("Escape"); // the panel that a wide portal starts with
  const ask = (text: string) => status(page, { level: "info", text, action: 1 });
  await ask("One asks something.");
  await fails(page, "Two");
  await ask("Three asks something.");
  expect(await order(page)).toEqual(["One", "Two", "Three"]);
  await page.setViewportSize({ width: 320, height: 256 });
  await expect.poll(() => order(page)).toEqual(["Two", "One", "Three"]);
  await expect(page.locator("mp-status .msg", { hasText: "Two" })).toBeInViewport({ ratio: 1 });
  // Somebody is on one of them: it keeps its place, and what fails now comes beside it.
  await page.locator("mp-status .msg", { hasText: "One" }).getByRole("button", { name: "Dismiss" }).focus();
  await fails(page, "Four");
  expect(await order(page)).toEqual(["Two", "One", "Four", "Three"]);
  await page.locator(".mp-map").focus();
  await expect.poll(() => order(page)).toEqual(["Two", "Four", "One", "Three"]);
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect.poll(() => order(page)).toEqual(["One", "Two", "Three", "Four"]);
});

// Where not all messages fit, a count says how many are out of view and leads to them.
const count = (page: Page) => page.locator("mp-status").getByRole("button", { name: /^\d+ more messages?$/ });
/** How the page shows that there are more: the count, or a shaded edge where a count has no place. */
const sign = async (page: Page) => (await page.locator("mp-status").getAttribute("data-sign")) ?? "";
/** How much of a message can be seen, from 0 to 1. */
const seen = (page: Page, text: string) =>
  page.locator("mp-status .msg", { hasText: text }).evaluate((e) => {
    const [a, b] = [e.getBoundingClientRect(), e.closest(".list")!.getBoundingClientRect()];
    return Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)) / a.height;
  });

async function lowWithPanel(page: Page, width: number, height: number) {
  await page.addInitScript(() => localStorage.setItem("mp.tour.v1", "1"));
  await page.setViewportSize({ width, height });
  await openScene(page, { layers: "&l=sst-mur&l=level&l=cities" });
  await page.keyboard.press("Escape");
  await openPanel(page, "Layers");
}

for (const [width, height, how, then = how] of [
  [320, 225, "count"],
  [320, 256, "count"],
  [480, 225, "edge", "count"],
  [568, 232, "edge"],
  [640, 225, "edge"],
] as [number, number, string, string?][])
  test(`a failure out of view is told of at once, and in view when the mouse leaves, at ${width} x ${height}`, async ({
    page,
    hasTouch,
  }) => {
    test.skip(Boolean(hasTouch), "with a mouse");
    await lowWithPanel(page, width, height);
    await status(page, { level: "info", text: "Cities shows 24 hours, not 3 days.", action: 1 });
    const cities = page.locator("mp-status .msg", { hasText: "Cities" });
    await cities.getByRole("button", { name: "Dismiss" }).hover();
    expect(await sign(page), "nothing is out of view").toBe("");
    const before = (await cities.boundingBox())!;
    await fails(page, "Lakes");
    await expect.poll(() => sign(page)).toBe(how);
    if (how === "count") await expect(count(page)).toHaveText("1 more message");
    else await expect(count(page)).toBeHidden();
    expect(Math.abs((await cities.boundingBox())!.y - before.y), "moved by").toBeLessThanOrEqual(1);
    await page.mouse.move(width / 2, 1);
    await expect.poll(() => seen(page, "Lakes"), "how much of the failure is in view").toBeGreaterThan(0.7);
    await expect.poll(() => sign(page), "now for the other one").toBe(then);
  });

test("the count is there beside a wide button too, if need be in fewer words", async ({ page, hasTouch }) => {
  test.skip(Boolean(hasTouch), "with a mouse");
  await page.setViewportSize({ width: 320, height: 225 });
  const message = await openWithMessage(page);
  await openPanel(page, "Layers");
  await message.getByRole("button", { name: "Dismiss" }).hover();
  await fails(page, "Cities");
  await expect(count(page), "its name has all the words").toBeVisible();
  const [line, use, cross] = await Promise.all(
    [
      count(page),
      message.getByRole("button", { name: "Use 24 hours" }),
      message.getByRole("button", { name: "Dismiss" }),
    ].map(async (b) => (await b.boundingBox())!),
  );
  expect(line!.x).toBeGreaterThan(use!.x + use!.width);
  expect(line!.x + line!.width).toBeLessThan(cross!.x);
  await page.mouse.move(160, 1);
  await expect.poll(() => seen(page, "Cities")).toBeGreaterThan(0.7);
});

for (const by of ["mouse", "keyboard"] as const)
  test(`the count leads to the message that is out of view, by ${by}`, async ({ page, hasTouch }) => {
    test.skip(Boolean(hasTouch), "with a mouse and a keyboard");
    await lowWithPanel(page, 320, 256);
    await status(page, { level: "info", text: "Cities shows 24 hours, not 3 days.", action: 1 });
    const dismiss = page
      .locator("mp-status .msg", { hasText: "Cities" })
      .getByRole("button", { name: "Dismiss" });
    if (by === "mouse") await dismiss.hover();
    else await dismiss.focus();
    await fails(page, "Lakes");
    await expect(count(page)).toBeVisible();
    const press = async () => {
      if (by === "mouse") return count(page).click();
      await count(page).focus();
      await page.keyboard.press("Enter");
    };
    for (const name of ["Lakes", "Cities", "Lakes"]) {
      if ((await seen(page, name)) < 0.5) await press();
      await expect.poll(() => seen(page, name), name).toBe(1);
      await expect(count(page)).toHaveText("1 more message");
    }
    if (by === "keyboard") await expect(count(page)).toBeFocused();
    await page
      .locator("mp-status .msg", { hasText: "Lakes" })
      .getByRole("button", { name: "Try again" })
      .click();
    expect(await ran(page)).toEqual(["Lakes"]);
  });

for (const height of [192, 200, 208, 216, 225])
  test(`Enter on the count goes on to a message that has no place for it, at 320 x ${height}`, async ({
    page,
    hasTouch,
  }) => {
    test.skip(Boolean(hasTouch), "with a keyboard");
    const dismiss = (name: string) =>
      page.locator("mp-status .msg", { hasText: name }).getByRole("button", { name: "Dismiss" });
    await lowWithPanel(page, 320, height);
    await fails(page, "Lakes");
    await dismiss("Lakes").focus(); // so it stays in view when the other one comes
    await status(page, { level: "error", text: "Ports: could not load (nothing within 15 s)" });
    await expect(count(page)).toBeVisible();
    await count(page).focus();
    await page.keyboard.press("Enter");
    await expect.poll(() => sign(page)).toBe("edge");
    expect(await seen(page, "Ports")).toBeGreaterThan(0.5);
    await expect(dismiss("Ports")).toBeFocused();
  });

test("the count has a line of its own where there is room for one, and goes with the messages", async ({
  page,
  hasTouch,
}) => {
  // Buttons are higher with touch, and so is the line.
  await page.setViewportSize({ width: 1280, height: hasTouch ? 560 : 380 });
  await openScene(page);
  await page.keyboard.press("Escape");
  const names = ["Lakes", "Ports", "Roads", "Rivers", "Woods"];
  for (const name of names) await fails(page, name);
  await expect(count(page)).toHaveText(hasTouch ? "1 more message" : "2 more messages");
  const list = (await page.locator("mp-status .list").boundingBox())!;
  const line = (await count(page).boundingBox())!;
  expect(line.y, "under the list").toBeGreaterThanOrEqual(list.y + list.height);
  await count(page).click();
  await expect.poll(() => seen(page, "Woods")).toBe(1);
  await expect(count(page)).toBeVisible();
  for (const name of names.slice(1)) {
    const message = page.locator("mp-status .msg", { hasText: name });
    await message.getByRole("button", { name: "Dismiss" }).click();
    await expect(message).toHaveCount(0);
  }
  expect(await seen(page, "Lakes")).toBe(1);
  await expect(count(page)).toHaveCount(0);
});

test("of seven layers that fail none is left out: what is seen and the count make seven", async ({
  page,
}) => {
  await openScene(page);
  await page.keyboard.press("Escape");
  const names = ["Lakes", "Ports", "Roads", "Rivers", "Woods", "Dunes", "Hills"];
  for (const name of names) await fails(page, name, name.toLowerCase());
  await expect(page.locator("mp-status .msg")).toHaveCount(names.length);
  const inView = async () => {
    const parts = await Promise.all(names.map((name) => seen(page, name)));
    return parts.filter((part) => part >= 0.5).length; // the count has those of which less is seen
  };
  const more = async () =>
    (await count(page).isVisible()) ? parseInt((await count(page).innerText()).trim(), 10) : 0;
  await expect.poll(async () => (await inView()) + (await more())).toBe(names.length);
  // Each one can be reached and closed.
  for (const name of names) {
    const message = page.locator("mp-status .msg", { hasText: name });
    await message.getByRole("button", { name: "Dismiss" }).click();
    await expect(message).toHaveCount(0);
  }
});

test("a screen reader hears the count once", async ({ page }) => {
  await lowWithPanel(page, 320, 256);
  await page.evaluate(() => {
    const root = document.querySelector("mp-app")!.shadowRoot!.querySelector("mp-status")!.shadowRoot!;
    const heard: string[] = ((window as unknown as { __heard: string[] }).__heard = []);
    for (const region of root.querySelectorAll('[role="status"]:not(.list)'))
      new MutationObserver(() => {
        const text = region.textContent.trim();
        if (text) heard.push(text);
      }).observe(region, { childList: true, characterData: true, subtree: true });
  });
  await fails(page, "Lakes");
  await fails(page, "Ports");
  await expect(count(page)).toBeVisible();
  await count(page).click();
  await expect.poll(() => seen(page, "Ports")).toBe(1);
  await page.setViewportSize({ width: 330, height: 256 });
  await loads(page, "roads");
  await loaded(page, "roads");
  await expect(count(page)).toBeVisible();
  const heard = await page.evaluate(() => (window as unknown as { __heard: string[] }).__heard);
  expect(heard).toEqual(["1 more message"]);
});

test.describe("by touch", () => {
  test.use({ hasTouch: true });
  for (const [width, height, how] of [
    [320, 256, "count"],
    [640, 200, "edge"],
  ] as const)
    test(`two failures where one fits: there is a sign of the other at ${width} x ${height}`, async ({
      page,
    }) => {
      await lowWithPanel(page, width, height);
      await fails(page, "Lakes");
      expect(await sign(page)).toBe("");
      await fails(page, "Ports");
      await expect.poll(() => sign(page)).toBe(how);
      expect(await seen(page, "Lakes")).toBeGreaterThan(0.7);
      if (how !== "count") return;
      await count(page).tap();
      await expect.poll(() => seen(page, "Ports")).toBeGreaterThan(0.7);
    });
});

test("nothing of the pointer is kept when the portal is taken off the page", async ({ page, hasTouch }) => {
  test.skip(Boolean(hasTouch), "with a mouse");
  await page.addInitScript(() => localStorage.setItem("mp.tour.v1", "1"));
  await page.setViewportSize({ width: 1280, height: 800 });
  await openScene(page, { box: [667, 500], layers: "&l=sst-mur&l=level&l=cities" });
  await status(page, { level: "info", text: "Cities shows 24 hours, not 3 days.", action: 1 });
  const portal = page.locator(".mp-portal");
  const cities = page.locator("mp-status .msg", { hasText: "Cities" });
  const inPortal = async () => Math.round((await cities.boundingBox())!.y - (await portal.boundingBox())!.y);
  const move = (px: number) =>
    portal.evaluate((el, px) => {
      const { parentElement } = el;
      el.remove();
      parentElement!.style.marginBlockStart = `${px}px`;
      parentElement!.append(el);
    }, px);
  await move(80);
  const before = await inPortal();
  await cities.getByRole("button", { name: "Dismiss" }).hover();
  await move(0); // the message is higher now, and the pointer under it
  await expect(cities).toBeVisible();
  await expect.poll(inPortal).toBe(before);
  await fails(page, "Lakes");
  await expect(page.locator("mp-status .msg.error")).toBeVisible();
  expect(await inPortal()).toBe(before);
});
