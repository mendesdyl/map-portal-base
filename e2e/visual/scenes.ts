// The portal with fixed data, clock and backdrop, and every surface of it brought on screen, for the tests here.
import { expect, type Page } from "@playwright/test";
import type { LookConfig } from "../../src/core/types";
import type { AppContext } from "../../src/index";
import { lookTokens } from "../../src/core/look";
import { ACCENTS } from "../fixtures/accents";
import { RECENT } from "../fixtures/layers";
import {
  editConfig,
  editLayers,
  expandLegend,
  mockCoverage,
  openFrom,
  prepare,
  waitForRender,
} from "../helpers";
import { makePng } from "../png";

const CORS = { "access-control-allow-origin": "*" };
const solid = (v: number) => makePng(256, () => [v, v, v, 255]);
/** Blocks of 64, 16 and 4 px in strong colours, black and white: harder on glass than any imagery. */
const COLOURS = [
  [255, 255, 255],
  [0, 0, 0],
  [214, 40, 20],
  [255, 226, 60],
  [16, 74, 158],
  [30, 140, 60],
  [150, 210, 255],
  [120, 70, 30],
] as const;
const busy = makePng(256, (x, y) => {
  const cell = [64, 16, 4][((x >> 6) + (y >> 6)) % 3]!;
  const [cx, cy] = [Math.floor(x / cell), Math.floor(y / cell)];
  return [...COLOURS[(cx * 3 + cy * 5 + ((cx * cy) % 7)) % COLOURS.length]!, 255];
});
const BACKDROPS = { black: solid(0), white: solid(255), busy };
export type Backdrop = keyof typeof BACKDROPS;
export const backdrops = Object.keys(BACKDROPS) as Backdrop[];
const clear = makePng(256, () => [0, 0, 0, 0]);

/** The greyest tints that the schema allows: on these everything is hardest to read. */
const GREYEST = { light: "#f8f8f8", dark: "#181818" };
/** What a portal might set: nothing (the base's own blue), or an accent of its own. */
export const LOOKS: Record<string, LookConfig | undefined> = {
  base: undefined,
  ...Object.fromEntries(
    Object.entries({ "greyest blue": { light: "#005ea2", dark: "#4cc2ff" }, ...ACCENTS }).map(([name, c]) => [
      name,
      { accent: typeof c === "string" ? { light: c, dark: c } : c, tint: GREYEST },
    ]),
  ),
};

/**
 * What a failing test here leaves behind: the steps, the page at each step, and a last picture. No film strip: over the
 * busy backdrop its frames take 9 MB a test, and a new look can fail them all at once.
 */
export const REPORT = {
  trace: { mode: "retain-on-failure", screenshots: false, attachments: false },
  screenshot: "only-on-failure",
} as const;

type Window_ = { __mp: AppContext };

const shown = new WeakMap<Page, Backdrop>();

export interface Scene {
  /** One of LOOKS. */
  look?: string;
  /** Size of the portal in the page; without it, it fills the page. */
  box?: [width: number, height: number];
  /** Address fields for the layers. */
  layers?: string;
  /** The window, as the address has it. */
  when?: string;
  /** Text that differs from the demo's: a notice, for one. */
  notices?: object[];
}

export async function openScene(
  page: Page,
  { look = "base", box, layers = "", when = "2026-12-10", notices }: Scene = {},
) {
  await prepare(page);
  await editLayers(page, "gridded", (all) => all.push({ ...RECENT }));
  await mockCoverage(page.context());
  shown.set(page, shown.get(page) ?? "busy");
  // Everything that draws a map is the backdrop, or clear: the data layers stay in the list and the legend.
  await page.route(/^https?:\/\/(?!localhost)\S*\/\d+\/\d+\/\d+(\.\w+)?(\?\w+)?$/, (route) =>
    route.fulfill({
      contentType: "image/png",
      headers: CORS,
      body: /arcgisonline/.test(route.request().url()) ? BACKDROPS[shown.get(page)!] : clear,
    }),
  );
  await editConfig<{ ui: { look?: LookConfig } }>(page, "app.json", (doc) => {
    if (LOOKS[look]) doc.ui.look = LOOKS[look];
  });
  if (notices) await page.route("**/config/notices.json", (r) => r.fulfill({ json: { notices } }));
  await page.emulateMedia({ reducedMotion: "reduce" }); // everything is measured where it comes to rest
  await page.clock.install({ time: new Date("2026-12-14T12:00:00Z") });
  await page.goto(`/e2e/pages/look.html?v=-68,23,3&d=${when}${layers}${box ? `#box=${box.join("x")}` : ""}`);
  await page.waitForFunction(() => Boolean((window as unknown as Partial<Window_>).__mp));
  await waitForRender(page);
}

/** Put another picture under the portal, without loading the page again. */
export async function setBackdrop(page: Page, backdrop: Backdrop) {
  shown.set(page, backdrop);
  await page.evaluate((name) => {
    const { map } = (window as unknown as Window_).__mp.map;
    for (const layer of map.getAllLayers()) {
      const source = layer.getSource() as { getUrls?(): string[] | null; setUrl(url: string): void } | null;
      const url = source?.getUrls?.()?.find((u) => u.includes("arcgisonline")); // the basemap
      // An address of its own: the browser would show the tiles it has for one that it knows.
      if (url) source!.setUrl(`${url.split("?")[0]}?${name}`);
    }
  }, backdrop);
  await waitForRender(page);
  expect(await mapShows(page), "the picture on the map").toBe(backdrop);
}

/** What the lowest canvas of the map has on it, so that no test measures over another backdrop than it says. */
const mapShows = (page: Page): Promise<Backdrop> =>
  page.evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement>(".mp-map canvas")!;
    const { data } = canvas.getContext("2d")!.getImageData(0, canvas.height >> 2, canvas.width, 1);
    const colours = new Set<string>();
    for (let i = 0; i < data.length; i += 4) colours.add(data.slice(i, i + 3).join(","));
    if (colours.size > 2) return "busy";
    return (colours.has("0,0,0") ? "black" : "white") as "black" | "white";
  });

/** Another of LOOKS, without loading the page again. */
export const setLook = (page: Page, look: string) =>
  page.locator(".mp-portal").evaluate((el, tokens) => {
    for (const [name, value] of Object.entries(tokens)) el.style.setProperty(name, value);
  }, lookTokens(LOOKS[look]));

export type Surface = "glass" | "solid" | "contrast";
/** Choose the mode as the Display settings do. e2e/display.spec.ts has the system. */
export async function setMode(page: Page, theme: "light" | "dark", surface: Surface) {
  await page.evaluate(
    ([colours, surfaces]) =>
      (window as unknown as Window_).__mp.display.choose({ colours, surfaces, motion: "still" }),
    [theme, surface] as const,
  );
  await expect(page.locator(".mp-portal")).toHaveAttribute("data-surface", surface);
}

/** Say something on the page, as a layer would. */
export const status = (page: Page, message: object) =>
  page.evaluate((m) => {
    const ctx = (window as unknown as Window_).__mp;
    ctx.status.push({
      ...m,
      ...("action" in m ? { action: { label: "Try again", run: () => undefined } } : {}),
    } as never);
  }, message);

/** Say that the layer "Sea level anomaly" has nothing for the selected day. */
export const noData = async (page: Page, seen = true) => {
  await page.evaluate(() => {
    const { status, store } = (window as unknown as Window_).__mp;
    const { when, layers } = store.get();
    const { uid } = layers.find((l) => l.id === "level")!;
    status.push({
      level: "error", // the others go away by themselves
      text: `Sea level anomaly has no data for 10 Dec 2026.`,
      uid: `${uid}:look`,
      noData: { layerId: "level", when, layerUid: uid },
    });
  });
  if (seen) await expect(page.locator("mp-nodata-notice .notice")).toBeVisible();
};

/** The panel of a button at the side; its title is another one when the button opens a part of it. */
export const openPanel = async (page: Page, name: string, title = name) => {
  const button = page
    .locator("mp-app .rail")
    .getByRole("button", { name: new RegExp(`^${name}`) })
    .first();
  if ((await button.getAttribute("aria-expanded")) !== "true") await button.click();
  // Not by its button: a very low portal has no place for the icons beside an open panel.
  await expect(page.locator("mp-app .drawer").getByRole("heading", { name: title }).first()).toBeVisible();
};
const clickMap = async (page: Page) => {
  await page.locator(".mp-map").focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("mp-point-popup").getByRole("dialog")).toBeVisible();
};

const DATA = "&l=sst-mur&l=level&l=cities";
const NOTICE = {
  id: "work",
  severity: "warning",
  title: "Maintenance on Tuesday",
  text: "Some layers may answer slowly.",
  links: [{ text: "Read more", url: "https://docs.example/work" }],
  dismissible: true,
};
/**
 * The date bar with all that it can hold (hours and minutes, the length of the window, its first day), a layer that
 * says that it shows less than it is asked for, and the badge of that layer on its card and in the legend.
 */
export const WINDOW = {
  layers: "&l=level&l=geocolor-east&l=recent",
  when: "2026-12-14,3d",
  show: async (page: Page) => {
    const bar = page.locator("mp-datebar");
    const pill = bar.locator(".pill");
    if (await pill.isVisible()) await pill.click();
    await openFrom(page);
    for (const label of ["Hour (UTC)", "Minute (UTC)", "Length", "From"])
      await expect(bar.getByLabel(label, { exact: true })).toBeVisible();
    const says = / shows 24 hours to 2026-12-14 .+, not 3 days\./;
    await expect(page.locator("mp-status .msg", { hasText: says })).toBeVisible();
  },
} satisfies Scene & { show(page: Page): Promise<void> };
const FIRST_VISIT = () => localStorage.removeItem("mp.tour.v1");

export interface View extends Scene {
  /** Brings the surfaces on screen. */
  show?: (page: Page) => Promise<void>;
  /** Surfaces to picture one by one; the whole view is measured either way. */
  surfaces: Record<string, string>;
  firstVisit?: boolean;
}

/** Between them these show every surface there is. */
export const VIEWS: Record<string, View> = {
  layers: {
    layers: `${DATA}&l=hourly&t=06:00Z`,
    notices: [NOTICE],
    firstVisit: true,
    show: async (page) => {
      await page
        .locator("mp-active-section")
        .getByRole("button", { name: /^On the map/ })
        .click();
      await expandLegend(page);
      await status(page, {
        level: "error",
        text: "World cities: the service did not answer (HTTP 503).",
        action: 1,
      });
      await status(page, { level: "busy", text: "Loading Sea level anomaly" });
      // From the top of a row on: where the list stands otherwise depends on the height of the letters.
      await page
        .locator("mp-layers-panel .tree button", { hasText: /^\s*Sea surface temperature/ })
        .first()
        .evaluate((el) => el.scrollIntoView({ block: "start" }));
    },
    surfaces: {
      rail: "mp-app .rail",
      drawer: "mp-app .drawer",
      "date-bar": "mp-datebar .bar",
      legend: "mp-legend section.legend",
      status: "mp-status",
      notices: "mp-notices",
      "map-tools": "mp-map-tools .tools",
      zoom: ".ol-zoom",
      coordinates: "mp-readout",
      credits: "mp-attribution",
    },
  },
  window: {
    ...WINDOW,
    show: async (page) => {
      await openPanel(page, "Layers");
      await page
        .locator("mp-active-section")
        .getByRole("button", { name: /^On the map/ })
        .click();
      await expandLegend(page);
      await WINDOW.show(page);
      for (const where of ["mp-active-section", "mp-legend"])
        await expect(page.locator(`${where} .badge`).first()).toHaveText("24 hours to 2026-12-14 12:00 UTC");
      // Nothing is pointed at, and no part of a date is marked: the browser writes that in a colour of its own.
      await page.locator("mp-app .drawer h2").hover();
      await page.locator("mp-datebar #from").blur();
    },
    surfaces: {
      card: "mp-active-section",
      "date-bar": "mp-datebar .bar",
      legend: "mp-legend section.legend",
      status: "mp-status",
    },
  },
  toolkit: {
    layers: DATA,
    show: async (page) => {
      await openPanel(page, "Toolkit");
      await noData(page);
      await page.getByRole("button", { name: /^(Hide|Collapse|Retract).*date/i }).click();
    },
    surfaces: { drawer: "mp-app .drawer", "no-data": "mp-nodata-notice", "date-pill": "mp-datebar .pill" },
  },
  popup: {
    layers: DATA,
    show: async (page) => {
      await openPanel(page, "Basemaps");
      await clickMap(page);
    },
    surfaces: { drawer: "mp-app .drawer", popup: "mp-point-popup .popup" },
  },
  help: {
    layers: DATA,
    show: (page) => openPanel(page, "Help"),
    surfaces: { drawer: "mp-app .drawer" },
  },
  "my-data": {
    layers: DATA,
    show: (page) => openPanel(page, "My data"),
    surfaces: { drawer: "mp-app .drawer" },
  },
  download: {
    layers: DATA,
    show: async (page) => {
      await openPanel(page, "Download");
      await page.keyboard.press("Escape");
      await openPanel(page, "Layers");
      await page
        .locator("mp-active-section")
        .getByRole("button", { name: /^On the map/ })
        .click();
      await page
        .locator("mp-active-section")
        .getByRole("button", { name: /^Download data/ })
        .first()
        .click();
      await expect(page.locator("mp-data-menu")).toBeAttached();
    },
    surfaces: { menu: "mp-data-menu .menu" },
  },
  description: {
    layers: DATA,
    show: async (page) => {
      await openPanel(page, "Layers");
      await page
        .locator("mp-layers-panel")
        .getByRole("button", { name: /^Layer description/ })
        .first()
        .click();
      await expect(page.locator("dialog[open]")).toBeVisible();
    },
    surfaces: { dialog: "dialog[open]" },
  },
  palette: {
    layers: DATA,
    show: async (page) => {
      await openPanel(page, "Layers");
      await page
        .locator("mp-active-section")
        .getByRole("button", { name: /^On the map/ })
        .click();
      await page
        .locator("mp-active-section")
        .getByRole("button", { name: /^Edit palette/ })
        .first()
        .click();
      await expect(page.locator("mp-palette-window")).toBeAttached();
    },
    surfaces: { window: "mp-float-window .win" },
  },
  tour: {
    layers: DATA,
    show: async (page) => {
      await openPanel(page, "Help");
      await page.getByRole("button", { name: "Take the tour" }).click();
      await expect(page.locator("mp-tour").getByRole("dialog")).toBeVisible();
    },
    surfaces: { card: "mp-tour [role=dialog]" },
  },
};

export async function openView(page: Page, view: View) {
  if (view.firstVisit) await page.addInitScript(FIRST_VISIT);
  await openScene(page, view);
  await view.show?.(page);
}
