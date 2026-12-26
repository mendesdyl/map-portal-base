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

/** "Recent: shows 24 hours, not 3 days", with "Use 24 hours" and Dismiss. */
async function openWithMessage(page: Page) {
  await page.addInitScript(() => localStorage.setItem("mp.tour.v1", "1"));
  await openScene(page, WINDOW);
  await page.keyboard.press("Escape"); // a wide portal starts with its panel open
  const message = page.locator("mp-status .msg", { hasText: " shows 24 hours, not 3 days." });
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
