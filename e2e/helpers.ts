import { expect, type Locator, type Page } from "@playwright/test";
import { COASTLINES, HOURLY, LEVEL, TRACKS } from "./fixtures/layers";
import type { When } from "../src/core/types";
import { mockNetwork } from "./network";

type Edit = (doc: never) => void;
const edits = new WeakMap<Page, Map<string, Edit[]>>();

/**
 * Change a config file on its way to the app: `edit` gets the parsed JSON of public/config/<file> and changes it in
 * place. Edits of one file add up, in the order they were asked for.
 */
export async function editConfig<T>(page: Page, file: string, edit: (doc: T) => void): Promise<void> {
  const files = edits.get(page) ?? new Map<string, Edit[]>();
  edits.set(page, files);
  const list = files.get(file);
  if (list) {
    list.push(edit as Edit);
    return;
  }
  const mine = [edit as Edit];
  files.set(file, mine);
  await page.route(`**/config/${file}`, async (route) => {
    const doc = (await (await route.fetch()).json()) as never;
    for (const e of mine) e(doc);
    await route.fulfill({ json: doc });
  });
}

/** A layer of the config files, as far as the tests change it. */
export interface LayerDoc {
  id: string;
  [key: string]: unknown;
}
export const editLayers = (page: Page, file: string, edit: (layers: LayerDoc[]) => void) =>
  editConfig<{ layers: LayerDoc[] }>(page, `layers/${file}.json`, (doc) => edit(doc.layers));
/** Change one layer of a config file. */
export const editLayer = (page: Page, file: string, id: string, change: (layer: LayerDoc) => void) =>
  editLayers(page, file, (layers) => change(layers.find((l) => l.id === id)!));

const prepared = new WeakSet<Page>();
/** The network fixtures and the test layers. `openApp()` does this; call it first to route over it. */
export async function prepare(page: Page): Promise<string[]> {
  const urls = await mockNetwork(page);
  if (prepared.has(page)) return urls;
  prepared.add(page);
  await editLayers(page, "gridded", (layers) => layers.unshift({ ...LEVEL }, { ...HOURLY }));
  await editLayers(page, "reference", (layers) => layers.push({ ...TRACKS }, { ...COASTLINES }));
  return urls;
}

/** Answer the tiles of the services whose address contains `part` with `status` and no picture. */
export async function failTiles(page: Page, part: string, status = 404): Promise<void> {
  await page.route(
    (url) => url.host.startsWith("gibs.") && url.pathname.includes(part),
    (route) => route.fulfill({ status, headers: { "access-control-allow-origin": "*" }, body: "" }),
  );
}

/**
 * Answer coverage.json (which sources are gone, other services' dates) with `body`, empty by default, so no
 * test depends on the demo's own file. Routed on the page when a test calls it, which wins.
 */
export async function mockCoverage(
  on: Page | ReturnType<Page["context"]>,
  body: { down?: Record<string, unknown>; sources?: Record<string, unknown> } = {},
): Promise<void> {
  await on.route("**/snapshots/coverage.json", (route) =>
    route.fulfill({ json: { generated: "2026-12-14T09:00:00Z", down: {}, sources: {}, ...body } }),
  );
}

/** Open the app and wait until the shell is mounted and the map has rendered once. */
export async function openApp(page: Page, query = ""): Promise<void> {
  await prepare(page);
  await mockCoverage(page.context());
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`/${query}`);
  await page.waitForFunction(() => Boolean((window as unknown as { __mp?: unknown }).__mp));
  await waitForRender(page);
  expect(errors, "uncaught page errors").toEqual([]);
}

/** Resolve on the next OpenLayers rendercomplete (all visible tiles loaded or failed). */
export async function waitForRender(page: Page, timeout = 20_000): Promise<void> {
  await page.evaluate(
    (ms) =>
      new Promise<void>((resolve, reject) => {
        const { map } = (window as unknown as { __mp: { map: { map: import("ol/Map").default } } }).__mp.map;
        const t = setTimeout(() => reject(new Error("map did not finish rendering")), ms);
        map.once("rendercomplete", () => {
          clearTimeout(t);
          resolve();
        });
        map.render();
      }),
    timeout,
  );
}

/**
 * Fraction of sampled canvas pixels that are painted (non-transparent and not the page background).
 * Only meaningful when every visible layer is CORS-enabled (otherwise the canvas is tainted).
 */
export async function paintedFraction(page: Page): Promise<number> {
  return page.evaluate(() => {
    const canvases = [...document.querySelectorAll<HTMLCanvasElement>("#map canvas")];
    let painted = 0;
    let total = 0;
    for (const c of canvases) {
      const ctx = c.getContext("2d", { willReadFrequently: true });
      if (!ctx || !c.width || !c.height) continue;
      const data = ctx.getImageData(0, 0, c.width, c.height).data;
      for (let i = 0; i < data.length; i += 4 * 97) {
        total++;
        if ((data[i + 3] ?? 0) > 0) painted++;
      }
    }
    return total ? painted / total : 0;
  });
}

export async function state(page: Page) {
  return page.evaluate(() =>
    (window as unknown as { __mp: { store: { get(): unknown } } }).__mp.store.get(),
  ) as Promise<{
    when: When;
    basemap: string;
    layers: { id: string; uid: string }[];
    view: { center: [number, number]; zoom: number };
  }>;
}

/** Show the date bar's From control (the calendar button) if it is hidden; returns the From input. */
export async function openFrom(page: Page) {
  const toggle = page.locator("mp-datebar .to-toggle");
  if ((await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();
  return page.getByLabel("From", { exact: true });
}

/** Expand the legend if it is collapsed (it loads collapsed, see app.json ui.legend.startCollapsed). Returns the legend locator. */
export async function expandLegend(page: Page) {
  const legend = page.locator("mp-legend");
  const toggle = legend.getByRole("button", { name: /^Legend/ }).first();
  if ((await toggle.getAttribute("aria-expanded")) === "false") await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  return legend;
}

/** The view toggle of a layer row in the Layers panel (an `aria-pressed` button, "Show {title} on map"). */
export function layerToggle(scope: Locator | Page, title: string, includeHidden = false): Locator {
  return scope.getByRole("button", { name: `Show ${title} on map`, exact: true, includeHidden });
}

/** Turn a layer on or off through its toggle, and wait for aria-pressed to follow. */
export async function setLayer(scope: Locator | Page, title: string, on: boolean): Promise<void> {
  const btn = layerToggle(scope, title);
  if ((await btn.getAttribute("aria-pressed")) !== String(on)) await btn.click();
  await expect(btn).toHaveAttribute("aria-pressed", String(on));
}

/** Turn a layer on or off from the Layers panel, wherever the panel is, and close it again. */
export async function switchLayer(page: Page, title: string, on: boolean): Promise<void> {
  const layersBtn = page.getByRole("button", { name: "Layers", exact: true });
  if ((await layersBtn.getAttribute("aria-expanded")) !== "true") await layersBtn.click();
  await page.locator("mp-layers-panel").getByRole("searchbox").fill(title);
  await setLayer(page, title, on);
  await page.keyboard.press("Escape"); // the drawer covers the date bar on phones
}

/** The "On the map" section at the bottom of the Layers panel. */
export const onTheMap = (page: Page) => page.locator("mp-active-section");

/**
 * Make sure the "On the map" section is open (via the Active layers rail button when the drawer is
 * not showing it, then its own toggle). Returns the section locator.
 */
export async function openOnTheMap(page: Page) {
  const sec = onTheMap(page);
  const toggle = sec.locator("button.toggle");
  if (!(await toggle.isVisible())) await page.getByRole("button", { name: /^Active layers/ }).click();
  await expect(toggle).toBeVisible();
  if ((await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  return sec;
}
