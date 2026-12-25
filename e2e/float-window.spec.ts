// The generic movable window (<cw-float-window>), on a window the test puts in the page. The palette editor's own
// docking beside the drawer is in palette-window.spec.ts.
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { openApp } from "./helpers";

const QUERY = "?v=-68,38,5&d=2026-12-10&l=sst-mur";
const TITLE = "Notes";
const SIZE = { width: 520, height: 400, phoneHeight: "70vh" };

/** Load the window's code (the palette editor uses it), as the app does on first use. */
async function start(page: Page) {
  await openApp(page, QUERY);
  const btn = page.getByRole("button", { name: "Active layers" });
  if ((await btn.getAttribute("aria-expanded")) !== "true") await btn.click();
  const section = page.locator("cw-active-section");
  const toggle = section.locator("button.toggle");
  if ((await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();
  await section.locator('button[data-tool="palette"]').click();
  await expect(page.locator("cw-palette-window")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator("cw-palette-window")).toHaveCount(0);
  await page.keyboard.press("Escape"); // the drawer
}

/** Open a window with the help button as its trigger, and move focus into it as its owner does. */
async function open(page: Page, title = TITLE) {
  await page.evaluate(
    async ([heading, size]) => {
      const el = Object.assign(document.createElement("cw-float-window"), {
        windowId: (heading as string).toLowerCase(),
        heading,
        closeLabel: `Close ${heading as string}`,
        spec: {
          ...(size as object),
          minWidth: 320,
          minHeight: 240,
          anchor: "center",
          gap: 10,
          x: null,
          y: null,
        },
        trigger: document
          .querySelector("cw-app")!
          .shadowRoot!.querySelector<HTMLElement>('[data-panel="help"]'),
      });
      el.innerHTML = "<p style='padding: 0 16px'>Anything can go in here.</p>";
      document.body.append(el);
      const win = el as unknown as { updateComplete: Promise<unknown>; focusFirst(): void };
      await win.updateComplete;
      win.focusFirst();
    },
    [title, SIZE] as const,
  );
  await expect(windowOf(page, title)).toBeVisible();
}

const windowOf = (page: Page, title = TITLE) => page.getByRole("dialog", { name: title });
const box = async (loc: ReturnType<Page["locator"]>) => {
  const b = await loc.boundingBox();
  if (!b) throw new Error("no box");
  return b;
};

async function dragTitle(
  page: Page,
  win: ReturnType<typeof windowOf>,
  title: string,
  dx: number,
  dy: number,
) {
  const t = await box(win.getByRole("heading", { name: title }));
  const x = t.x + t.width / 2;
  const y = t.y + t.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx / 2, y + dy / 2, { steps: 4 });
  await page.mouse.move(x + dx, y + dy, { steps: 4 });
  await page.mouse.up();
}

test.describe("movable window", () => {
  test("size and first position come from its settings", async ({ page }, info) => {
    test.skip(info.project.name === "phone", "desktop windows only");
    await start(page);
    await open(page);
    const b = await box(windowOf(page));
    expect(Math.round(b.width)).toBe(SIZE.width);
    expect(Math.round(b.height)).toBe(SIZE.height);
    const vw = page.viewportSize()!.width;
    expect(b.x + b.width / 2).toBeCloseTo(vw / 2, 0); // anchor: "center"
  });

  test("dragging the title bar moves it, and it stays inside the viewport", async ({ page }, info) => {
    test.skip(info.project.name === "phone", "no dragging on phones");
    await start(page);
    await open(page);
    const win = windowOf(page);
    const before = await box(win);
    await dragTitle(page, win, TITLE, -120, 60);
    const after = await box(win);
    expect(Math.round(after.x - before.x)).toBe(-120);
    expect(Math.round(after.y - before.y)).toBe(60);

    const vp = page.viewportSize()!;
    await dragTitle(page, win, TITLE, 3000, 3000); // far past the bottom-right
    let b = await box(win);
    expect(b.x + b.width).toBeLessThanOrEqual(vp.width + 0.5);
    expect(b.y + b.height).toBeLessThanOrEqual(vp.height + 0.5);
    await dragTitle(page, win, TITLE, -3000, -3000);
    b = await box(win);
    expect(b.x).toBeGreaterThanOrEqual(-0.5);
    expect(b.y).toBeGreaterThanOrEqual(-0.5);

    // Shrinking the browser pulls it back in.
    await page.mouse.move(0, 0);
    await dragTitle(page, win, TITLE, 3000, 3000);
    await page.setViewportSize({ width: 700, height: 500 });
    await expect
      .poll(async () => {
        const r = await box(win);
        return r.x + r.width <= 700.5 && r.y + r.height <= 500.5;
      })
      .toBe(true);
  });

  test("arrow keys move it (Shift = bigger), Alt+arrows resize, Esc closes and returns focus", async ({
    page,
  }, info) => {
    test.skip(info.project.name === "phone", "no dragging on phones");
    await start(page);
    await open(page);
    const win = windowOf(page);
    const title = win.getByRole("heading", { name: TITLE });
    await expect(title).toBeFocused(); // focus moved into the window
    const before = await box(win);
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("ArrowDown");
    let b = await box(win);
    expect(Math.round(b.x - before.x)).toBe(-20);
    expect(Math.round(b.y - before.y)).toBe(10);
    await page.keyboard.press("Shift+ArrowLeft");
    b = await box(win);
    expect(Math.round(b.x - before.x)).toBe(-70);
    await page.keyboard.press("Alt+ArrowRight");
    const wide = await box(win);
    expect(Math.round(wide.width - before.width)).toBe(10);
    for (let i = 0; i < 10; i++) await page.keyboard.press("Shift+ArrowUp");
    expect((await box(win)).y).toBeGreaterThanOrEqual(0);

    await page.keyboard.press("Escape");
    await expect(win).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Help", exact: true })).toBeFocused();
  });

  test("the close button works, and the position is remembered for the session", async ({ page }, info) => {
    test.skip(info.project.name === "phone", "no dragging on phones");
    await start(page);
    await open(page);
    const win = windowOf(page);
    await dragTitle(page, win, TITLE, -200, 40);
    const moved = await box(win);
    await win.getByRole("button", { name: "Close Notes" }).click();
    await expect(win).toHaveCount(0);
    await open(page);
    const again = await box(windowOf(page));
    expect(Math.round(again.x)).toBe(Math.round(moved.x));
    expect(Math.round(again.y)).toBe(Math.round(moved.y));
  });

  test("clicking a window brings it to the front", async ({ page }, info) => {
    test.skip(info.project.name === "phone", "no overlapping windows on phones");
    await start(page);
    await open(page, "First");
    await open(page, "Second");
    // Slide the second window so both titles are reachable.
    await dragTitle(page, windowOf(page, "Second"), "Second", 300, 90);
    const z = (id: string) =>
      page.evaluate((w) => {
        const all = document.querySelectorAll<HTMLElement & { windowId: string }>("cw-float-window");
        return Number([...all].find((el) => el.windowId === w)?.style.zIndex);
      }, id);
    await windowOf(page, "First").getByRole("heading", { name: "First" }).click();
    expect(await z("first")).toBeGreaterThan(await z("second"));
    await windowOf(page, "Second").getByRole("heading", { name: "Second" }).click();
    expect(await z("second")).toBeGreaterThan(await z("first"));
  });

  test("on a phone it is a bottom sheet of the set height, and does not drag", async ({ page }, info) => {
    test.skip(info.project.name !== "phone", "phone project only");
    await start(page);
    await open(page);
    const win = windowOf(page);
    await expect(win).toBeVisible();
    await page.waitForTimeout(300); // slide-in
    const vp = page.viewportSize()!;
    const b = await box(win);
    expect(Math.round(b.x)).toBe(0);
    expect(Math.round(b.width)).toBe(vp.width);
    expect(Math.round(b.y + b.height)).toBe(vp.height);
    const vh = Number.parseFloat(SIZE.phoneHeight) / 100;
    expect(Math.abs(b.height - vp.height * vh)).toBeLessThan(2);
    await dragTitle(page, win, TITLE, 0, -150);
    expect(Math.round((await box(win)).y)).toBe(Math.round(b.y));
  });

  test("axe: no serious violations", async ({ page }) => {
    await start(page);
    await open(page);
    await expect(windowOf(page)).toBeVisible();
    await page.waitForTimeout(400);
    const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
    expect(r.violations.filter((v) => v.impact === "serious" || v.impact === "critical")).toEqual([]);
  });
});
