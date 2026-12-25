import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { mockCoverage, prepare } from "./helpers";

const SECOND: Record<string, unknown> = {
  "app.json": {
    title: "Second",
    shortTitle: "Second",
    description: "",
    about: "Another portal.",
    view: { center: [0, 0], zoom: 2, minZoom: 1, maxZoom: 9 },
    defaultBasemap: "ocean",
    defaultDaysBack: 1,
    basemaps: [
      {
        id: "ocean",
        title: "Ocean",
        url: "https://server.arcgisonline.com/ArcGIS/rest/services/Ocean/World_Ocean_Base/MapServer/tile/{z}/{y}/{x}",
        attribution: "Esri",
        maxZoom: 13,
      },
    ],
    featuredLayers: ["pins", "lost"],
    ui: { theme: "dark" },
    hosts: { "server.arcgisonline.com": { cors: true } },
    layerFiles: ["layers.json"],
    modules: {},
    snapshotsPath: "snapshots/",
    links: [],
  },
  "layertree.json": { groups: [{ id: "g", title: "Marks", layers: ["pins", "lost"] }] },
  "palettes.json": { palettes: [] },
  "layers.json": {
    layers: [
      {
        id: "pins",
        title: "Pins",
        group: "g",
        kind: "overlay",
        status: "active",
        attribution: "Test",
        source: { type: "pins", pins: [{ at: [0, 0], value: 7 }] },
      },
      {
        id: "lost",
        title: "Lost pins",
        group: "g",
        kind: "overlay",
        status: "active",
        attribution: "Test",
        source: { type: "pins", pins: [], broken: true },
      },
    ],
  },
};

type Ctx = import("../src/index").AppContext;
interface Hook {
  __portals: { ctx: Ctx; dispose(): void }[];
}

/** Runs `fn` with the context of portal `n` (0 is the demo's). */
const inPortal = <T>(page: Page, n: number, fn: (ctx: Ctx) => T) =>
  page.evaluate(
    ([i, code]) => {
      const { ctx } = (window as unknown as Hook).__portals[i as number]!;
      return (0, eval)(`(${code})`)(ctx) as T;
    },
    [n, fn.toString()] as const,
  );

async function openTwo(page: Page, query = ""): Promise<{ one: Locator; two: Locator }> {
  await prepare(page);
  await mockCoverage(page.context());
  await page.route("**/second/**", (route) => {
    const file = new URL(route.request().url()).pathname.replace("/second/config/", "");
    const json = SECOND[file];
    return json ? route.fulfill({ json }) : route.fulfill({ status: 404, body: "" });
  });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`/e2e/pages/two-portals.html${query}`);
  await page.waitForFunction(() => (window as unknown as Partial<Hook>).__portals?.length === 2);
  expect(errors).toEqual([]);
  return { one: page.locator("#one"), two: page.locator("#two") };
}

/** Every pixel of `el` is in the box of `portal`, once it stands still (a drawer slides in). */
async function expectInside(el: Locator, portal: Locator) {
  await expect
    .poll(async () => {
      const [a, b] = [(await el.boundingBox())!, (await portal.boundingBox())!];
      return (
        a.x >= b.x - 1 &&
        a.y >= b.y - 1 &&
        a.x + a.width <= b.x + b.width + 1 &&
        a.y + a.height <= b.y + b.height + 1
      );
    })
    .toBe(true);
}

test.describe("two portals side by side", () => {
  test("each draws its own config, theme and buttons", async ({ page }) => {
    const { one, two } = await openTwo(page);
    await expect(one.locator("#map canvas").first()).toBeVisible();
    await expect(two.locator("#second-map canvas").first()).toBeVisible();
    await expect(two.locator('button[data-panel="pins"]')).toHaveCount(1);
    await expect(one.locator('button[data-panel="pins"]')).toHaveCount(0);
    await expect(one.locator('button[data-panel="cart"]')).toHaveCount(1);
    await expect(two.locator('button[data-panel="cart"]')).toHaveCount(0);
    await expect(two.getByRole("group", { name: "Map tools" })).toHaveCount(1);
    await expect(one.getByRole("group", { name: "Map tools" })).toHaveCount(0);
    // The second one forces the dark theme; the first follows the system, which is light here.
    const background = (portal: Locator) =>
      portal.locator(".mp-portal").evaluate((el) => getComputedStyle(el).backgroundColor);
    expect([await background(one), await background(two)]).toEqual(["rgb(244, 246, 248)", "rgb(11, 17, 23)"]);
  });

  test("a panel, a key press and a layer stay in their portal", async ({ page }) => {
    const { one, two } = await openTwo(page);
    const open = async () => [
      await inPortal(page, 0, (c) => c.shell.open),
      await inPortal(page, 1, (c) => c.shell.open),
    ];
    for (const n of [0, 1]) await inPortal(page, n, (c) => c.shell.openPanel(null));
    expect(await open()).toEqual([null, null]);
    await two.locator("#second-map").focus();
    await page.keyboard.press("b");
    await expect.poll(open).toEqual([null, "basemaps"]);
    await expectInside(two.locator("mp-app .drawer"), two);
    await one.locator("#map").focus();
    await page.keyboard.press("l");
    await expect.poll(open).toEqual(["layers", "basemaps"]);
    await expectInside(one.locator("mp-app .drawer"), one);

    const layers = await inPortal(page, 0, (c) => c.store.get().layers.length);
    const address = page.url();
    await inPortal(page, 1, (c) => c.store.update((s) => ({ ...s, layers: [] })));
    await page.waitForTimeout(700); // longer than the pause before the address is written
    expect(page.url()).toBe(address);
    expect(await inPortal(page, 0, (c) => c.store.get().layers.length)).toBe(layers);
  });

  test("keys go to the portal that was last pressed, also on plain content", async ({ page }) => {
    const { one, two } = await openTwo(page);
    const open = async () => [
      await inPortal(page, 0, (c) => c.shell.open),
      await inPortal(page, 1, (c) => c.shell.open),
    ];
    const press = async (el: Locator) => {
      const box = (await el.boundingBox())!;
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    };
    for (const n of [0, 1]) await inPortal(page, n, (c) => c.shell.openPanel(null));
    await one.locator("#map").focus();
    await press(two.locator("mp-readout")); // coordinates: nothing there takes the focus
    await page.keyboard.press("?");
    await expect.poll(open).toEqual([null, "help"]);
    await press(two.locator("mp-help-panel p").first());
    await page.keyboard.press("Escape");
    await expect.poll(open).toEqual([null, null]);
    await press(one.locator("mp-readout"));
    await page.keyboard.press("l");
    await expect.poll(open).toEqual(["layers", null]);
  });

  test("a click asks that portal's services, and one that fails says so", async ({ page }) => {
    const { one, two } = await openTwo(page);
    await inPortal(page, 1, (c) => c.shell.openPanel(null));
    await inPortal(page, 1, (c) =>
      c.store.update((s) => ({
        ...s,
        layers: ["pins", "lost"].map((id) => ({ uid: id, id, opacity: 1, visible: true })),
      })),
    );
    await two.locator("#second-map").focus();
    await page.keyboard.press("Enter"); // the middle of the map, where the pin is
    const popup = two.locator("mp-point-popup .popup");
    await expect(popup).toBeVisible();
    // No date and no service to name: the layer has neither.
    await expect(popup.locator('li[data-uid="pins"]')).toHaveText(/^\s*Pins\s*7\s*$/);
    await expect(popup.locator('li[data-uid="lost"]')).toContainText("the service did not answer (HTTP 503)");
    await expectInside(popup, two);
    await expect(one.locator("mp-point-popup .popup")).toHaveCount(0);
  });

  test("one goes on when the other is disposed of", async ({ page }) => {
    const { one, two } = await openTwo(page);
    await page.evaluate(() => (window as unknown as Hook).__portals[0]!.dispose());
    await expect(one.locator("*")).toHaveCount(0);
    await inPortal(page, 1, (c) => c.shell.openPanel(null));
    await page.locator("body").press("l"); // the only portal left hears the page's keys
    await expect(two.locator("mp-layers-panel")).toBeVisible();
  });

  test("a portal that was used a lot leaves nothing running", async ({ page }) => {
    // Keeps count of what our code has listening on the page, and ticking. Playwright listens too.
    await page.addInitScript(() => {
      const open = new Set<string>();
      const ids = new WeakMap<object, number>();
      let next = 0;
      const ours = () => /\/assets\//.test(new Error().stack ?? "");
      const idOf = (o: object) => ids.get(o) ?? (ids.set(o, ++next), next);
      for (const [name, target] of Object.entries({ window, document })) {
        const { addEventListener: add, removeEventListener: remove } = target;
        const key = (type: string, fn: object, o: unknown) =>
          `${name} ${type} ${typeof o === "object" ? Boolean((o as AddEventListenerOptions)?.capture) : Boolean(o)} ${idOf(fn)}`;
        target.addEventListener = (type: string, fn: never, o?: AddEventListenerOptions | boolean) => {
          add.call(target, type, fn, o);
          if (!fn || !ours()) return;
          const k = key(type, fn, o);
          open.add(k);
          if (typeof o === "object") o.signal?.addEventListener("abort", () => open.delete(k));
        };
        target.removeEventListener = (type: string, fn: never, o?: EventListenerOptions | boolean) => {
          remove.call(target, type, fn, o);
          if (fn) open.delete(key(type, fn, o));
        };
      }
      const { setInterval: start, clearInterval: stop } = window;
      window.setInterval = ((fn: () => void, ms: number) => {
        const id = start(fn, ms);
        open.add(`interval ${id}`);
        return id;
      }) as typeof window.setInterval;
      window.clearInterval = (id) => {
        stop(id);
        open.delete(`interval ${id}`);
      };
      (window as unknown as { __open: Set<string> }).__open = open;
    });
    const listening = () => page.evaluate(() => [...(window as unknown as { __open: Set<string> }).__open]);
    const { one } = await openTwo(page, "?l=sst-mur");
    const before = await page.evaluate(() => {
      // Everything of the second portal is taken off first, so what is left at the end is the first one's.
      (window as unknown as Hook).__portals[1]!.dispose();
      return (window as unknown as { __open: Set<string> }).__open.size;
    });
    expect(before).toBeGreaterThan(0);

    await inPortal(page, 0, (c) => c.shell.openPanel("active"));
    await one.locator('mp-active-section [data-tool="palette"]').click();
    await expect(one.locator("mp-palette-window .win")).toBeVisible();
    await page.keyboard.press("Escape"); // on a phone it covers the panel
    for (const id of ["cart", "userdata", "toolkit", "help", "active"])
      await inPortal(page, 0, new Function("c", `return c.shell.openPanel("${id}")`) as (c: Ctx) => unknown);
    await one.locator('mp-active-section [data-tool="download"]').click();
    await expect(one.locator("mp-data-menu")).toHaveCount(1);
    await inPortal(page, 0, (c) => c.shell.openPanel(null));
    await one.locator("#map").focus();
    await page.keyboard.press("Enter");
    await expect(one.locator("mp-point-popup .popup")).toBeVisible();
    await inPortal(page, 0, (c) => c.tour.start());
    await expect(one.locator("mp-tour [role=dialog]")).toBeVisible();

    await page.evaluate(() => (window as unknown as Hook).__portals[0]!.dispose());
    await expect(page.locator(".mp-portal")).toHaveCount(0);
    expect(await listening()).toEqual([]);
  });

  test("have no serious accessibility violations", async ({ page }) => {
    await openTwo(page);
    const res = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
    const bad = res.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
    expect(bad.map((v) => [v.id, v.nodes.map((n) => n.target.join(" "))])).toEqual([]);
  });
});
