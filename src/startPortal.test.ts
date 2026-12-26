// @vitest-environment happy-dom
// Whole portals, two on one page: each with its own config, features and state, and each one gone for good
// after dispose().
import { inspect } from "node:util";
import { html, LitElement } from "lit";
import TileLayer from "ol/layer/Tile";
import VectorLayer from "ol/layer/Vector";
import XYZ from "ol/source/XYZ";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import demoUserData from "../public/config/userdata.json";
import { pinsFeature } from "./fixtures/pinsFeature";
import { userDataTools } from "./map/userData";
import { dayWindow, whenText } from "./time/window";
import { MpDateTag } from "./ui/mp-date-tag";
import type { MpDatebar } from "./ui/mp-datebar";
import { addDefaultToCart, linksFor } from "./ui/tools/dataAccessState";
import { openInfo } from "./ui/tools/infoDialog";
import type { MpPointPopup } from "./ui/tools/mp-point-popup";
import { studyLayerTool } from "./ui/tools/studyLayer";
import {
  addLayer,
  answerOf,
  focusTiles,
  isCorsHost,
  layerTools,
  repaintedLayer,
  setWhen,
  standardPanels,
  standardSources,
  startPortal,
  type Feature,
  type LayerConfig,
  type LegendBuilder,
  type PanelDef,
  type Portal,
  type PortalApi,
} from "./index";

const pins = (id: string, over: object = {}, source: object = {}): LayerConfig =>
  ({
    id,
    title: `Pins ${id}`,
    group: "g",
    kind: "overlay",
    status: "active",
    attribution: "Test",
    source: { type: "pins", pins: [{ at: [10, 10], value: 7 }], ...source },
    ...over,
  }) as unknown as LayerConfig;

/** The config folder of a portal, as files. */
function site(title: string, layers: LayerConfig[], app: object = {}) {
  return {
    "config/app.json": {
      title,
      shortTitle: title,
      description: "",
      about: "",
      view: { center: [0, 0], zoom: 2, minZoom: 1, maxZoom: 9 },
      defaultBasemap: "none",
      defaultDaysBack: 1,
      featuredLayers: [],
      basemaps: [],
      hosts: {},
      layerFiles: ["layers.json"],
      modules: {},
      snapshotsPath: "snapshots/",
      servicesFile: "services.json",
      links: [],
      ...app,
    },
    "config/layertree.json": {
      groups: [{ id: "g", title: "Group", layers: layers.map((l) => l.id) }],
    },
    "config/palettes.json": { palettes: [] },
    "config/services.json": {
      services: [{ id: "keyed", name: "Keyed", url: "https://k.test", key: { in: "query", name: "k" } }],
    },
    "config/layers.json": { layers },
  } as Record<string, unknown>;
}

let sites: Record<string, Record<string, unknown>>;
let portals: Portal[];
let asked: string[];
/** Paths that get no answer until `release` is called with them. */
let held: Set<string>;
let release: (path: string) => void;
/** The signals the requests were sent with. */
let signals: Map<string, AbortSignal | null | undefined>;

beforeEach(() => {
  portals = [];
  asked = [];
  held = new Set();
  signals = new Map();
  const waiting = new Map<string, () => void>();
  release = (path) => waiting.get(path)?.();
  sites = {
    one: site("One", [pins("a"), pins("a2")]),
    two: site("Two", [pins("b", {}, { broken: true })]),
  };
  vi.stubGlobal("fetch", async (input: string | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    asked.push(url.pathname);
    signals.set(url.pathname, init?.signal);
    if (held.has(url.pathname)) await new Promise<void>((done) => waiting.set(url.pathname, done));
    const [, name = "", ...rest] = url.pathname.split("/");
    const body = sites[name]?.[rest.join("/")];
    return body === undefined ? new Response("", { status: 404 }) : Response.json(body);
  });
  window.history.replaceState(null, "", "/");
});
afterEach(() => {
  portals.forEach((p) => p.dispose());
  document.body.replaceChildren();
  localStorage.clear();
  sessionStorage.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function newMount(): HTMLElement {
  const el = document.createElement("div");
  document.body.append(el);
  return el;
}
const standard = () => [standardSources(), standardPanels(), layerTools()];

async function start(name: string, over: Partial<Parameters<typeof startPortal>[0]> = {}) {
  const mount = over.mount ?? newMount();
  const portal = await startPortal({
    configUrl: `https://sites.test/${name}/config/`,
    features: [...standard(), pinsFeature()],
    ...over,
    mount,
  });
  portals.push(portal);
  await settled(portal);
  return { mount, portal, ctx: portal.ctx };
}
const add = ({ config, store }: Portal["ctx"], id: string) =>
  store.update((s) => addLayer(s, (x) => config.layers.get(x), id));
/** The shell has drawn itself. */
const settled = ({ ctx }: Portal) =>
  (ctx.shell as unknown as { updateComplete: Promise<unknown> }).updateComplete;
const shellRoot = (mount: HTMLElement) => mount.querySelector("mp-app")!.shadowRoot!;
const railIds = (mount: HTMLElement) =>
  [...shellRoot(mount).querySelectorAll<HTMLElement>("[data-panel]")].map((b) => b.dataset["panel"]);
const press = (key: string, on: EventTarget = document.body) =>
  on.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, composed: true, cancelable: true }));

/** Two portals that differ in everything they can differ in. */
async function startTwo() {
  const one = await start("one");
  const bare: Feature = {
    id: "bare",
    setup: (api) =>
      api.panel({ id: "about", label: "About", icon: "help", tag: "x-about", order: 1, key: "b" }),
  };
  const two = await start("two", { id: "second", urlSync: false, features: [bare, pinsFeature()] });
  return { one, two };
}

describe("two portals on one page", () => {
  it("have their own config, panels, source types, tools and address fields", async () => {
    const { one, two } = await startTwo();
    expect(one.ctx.config.app.title).toBe("One");
    expect(two.ctx.config.app.title).toBe("Two");
    expect(railIds(one.mount)).toEqual(
      expect.arrayContaining(["layers", "basemaps", "cart", "help", "pins"]),
    );
    expect(railIds(two.mount)).toEqual(expect.arrayContaining(["about", "pins"]));
    expect(railIds(two.mount)).not.toContain("layers");
    expect(one.ctx.registry.factory("kml")).toBeTypeOf("function");
    expect(two.ctx.registry.factory("kml")).toBeUndefined();
    expect(one.ctx.registry.layerTools().map((t) => t.id)).toEqual([
      "palette",
      "study",
      "info",
      "download",
      "cart",
    ]);
    expect(two.ctx.registry.layerTools()).toEqual([]);
  });

  it("have their own map element, with ids that do not clash", async () => {
    const { one, two } = await startTwo();
    expect(one.mount.querySelector(".mp-map")!.id).toBe("map");
    expect(two.mount.querySelector(".mp-map")!.id).toBe("second-map");
    expect(one.ctx.map.map.getTargetElement()).toBe(one.mount.querySelector(".mp-map"));
    expect(two.ctx.map.map.getTargetElement()).toBe(two.mount.querySelector(".mp-map"));
  });

  it("share no layers, cart, downloads, messages, notices, tour or keys", async () => {
    const { one, two } = await startTwo();
    add(one.ctx, "a");
    one.ctx.cart.add({ url: "https://x.test/f.nc", filename: "f.nc", label: "F", method: "file" });
    one.ctx.downloads.setBox([0, 0, 1, 1]);
    one.ctx.status.push({ level: "error", text: "only here" });
    one.ctx.notices.dismiss("n1");
    one.ctx.tour.markSeen();
    const service = one.ctx.config.services!.get("keyed")!;
    expect(one.ctx.keys.set(service, "first-portal-key")).toEqual({ ok: true, persisted: true });

    expect(two.ctx.store.get().layers).toEqual([]);
    expect(two.ctx.map.dataGroup.getLayers().getLength()).toBe(0);
    expect(two.ctx.cart.list()).toEqual([]);
    expect(two.ctx.downloads.get().box).toBeNull();
    expect(two.ctx.status.list()).toEqual([]);
    expect([...two.ctx.notices.dismissed()]).toEqual([]);
    expect(two.ctx.tour.seen()).toBe(false);
    expect(two.ctx.keys.get("keyed")).toBeNull();
    expect(two.ctx.status.push({ level: "info", text: "the first-portal-key" })).toBeGreaterThan(0);
  });

  it("keep what the browser stores apart, and the first portal's names are the plain ones", async () => {
    const { one, two } = await startTwo();
    const item = (n: string) => ({
      url: `https://x.test/${n}`,
      filename: n,
      label: n,
      method: "file" as const,
    });
    one.ctx.cart.add(item("one"));
    two.ctx.cart.add(item("two"));
    one.ctx.tour.markSeen();
    expect(JSON.parse(sessionStorage.getItem("mp.cart")!)).toEqual([item("one")]);
    expect(JSON.parse(sessionStorage.getItem("second:mp.cart")!)).toEqual([item("two")]);
    expect(localStorage.getItem("mp.tour.v1")).toBe("1");
    expect(localStorage.getItem("second:mp.tour.v1")).toBeNull();
    // Another tab changes the first portal's key: only that portal hears it.
    const heard: string[] = [];
    one.ctx.keys.subscribe(() => heard.push("one"));
    two.ctx.keys.subscribe(() => heard.push("two"));
    localStorage.setItem("mp.serviceKeys.v1", JSON.stringify({ keyed: "from-another-tab" }));
    window.dispatchEvent(new StorageEvent("storage", { key: "mp.serviceKeys.v1" }));
    expect(heard).toEqual(["one"]);
    // And the second hears its own, by the name it has there.
    localStorage.setItem("second:mp.serviceKeys.v1", JSON.stringify({ keyed: "for-the-second" }));
    window.dispatchEvent(new StorageEvent("storage", { key: "second:mp.serviceKeys.v1" }));
    expect(heard).toEqual(["one", "two"]);
    expect(two.ctx.keys.get("keyed")).toBe("for-the-second");
  });

  it("show tooltips with ids that do not clash", async () => {
    const { one, two } = await startTwo();
    const ids = [one, two].map(({ mount }) => {
      const units = document.createElement("span");
      units.dataset["tip"] = "meters";
      mount.querySelector(".mp-portal")!.append(units);
      units.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerType: "touch" }));
      const bubble = mount.querySelector('[role="tooltip"]')!;
      expect(bubble.textContent).toBe("meters");
      return bubble.id;
    });
    expect(new Set(ids).size).toBe(2);
  });

  it("only the one that owns the address reads and writes it", async () => {
    window.history.replaceState(null, "", "/?l=a:min=9");
    const { one, two } = await startTwo();
    expect(one.ctx.store.get().layers.map((l) => [l.id, l.extra])).toEqual([["a", { min: "9" }]]);
    expect(two.ctx.store.get().layers).toEqual([]);
    vi.useFakeTimers();
    try {
      add(two.ctx, "b");
      vi.advanceTimersByTime(2000);
      expect(window.location.search).not.toContain("b");
      add(one.ctx, "a2");
      vi.advanceTimersByTime(2000);
      expect(window.location.search).toContain("a2");
    } finally {
      vi.useRealTimers();
    }
  });

  it("a key press belongs to the portal it happened in, and outside both to the one last used", async () => {
    const { one, two } = await startTwo();
    const opened = () => [one.ctx.shell.open, two.ctx.shell.open];
    await one.ctx.shell.openPanel(null);
    await two.ctx.shell.openPanel(null);
    press("b", two.mount.querySelector(".mp-map")!);
    await vi.waitFor(() => expect(opened()).toEqual([null, "about"]));
    const focused = () => shellRoot(two.mount).activeElement?.id || shellRoot(two.mount).activeElement;
    await vi.waitFor(() => expect(focused()).toBe("drawer-title"));
    press("Escape");
    // Back on the button that opened it.
    const button = shellRoot(two.mount).querySelector('[data-panel="about"]');
    await vi.waitFor(() => expect(focused()).toBe(button));
    expect(opened()).toEqual([null, null]);
    one.mount.querySelector(".mp-map")!.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    press("b");
    await vi.waitFor(() => expect(opened()).toEqual(["basemaps", null]));
    press("Escape", two.mount.querySelector(".mp-map")!);
    expect(opened()).toEqual(["basemaps", null]);
  });

  it("opening Active layers in one reveals nothing in the other", async () => {
    const { one, two } = await startTwo();
    add(one.ctx, "a");
    await one.ctx.shell.openPanel(null);
    await two.ctx.shell.openPanel(null);
    await one.ctx.shell.openPanel("active");
    expect(one.ctx.shell.open).toBe("layers");
    expect(two.ctx.shell.open).toBeNull();
  });

  it("one goes on when the other is disposed of", async () => {
    const { one, two } = await startTwo();
    one.portal.dispose();
    expect(one.mount.childElementCount).toBe(0);
    expect(two.mount.querySelector("mp-app")).not.toBeNull();
    add(two.ctx, "b");
    expect(two.ctx.map.dataGroup.getLayers().getLength()).toBe(1);
    await two.ctx.shell.openPanel(null);
    press("b"); // the only portal left hears the page's keys
    await vi.waitFor(() => expect(two.ctx.shell.open).toBe("about"));
    // Its place and its address are free again.
    const again = await start("one", { mount: one.mount });
    expect(again.ctx.store.get().layers).toEqual([]);
  });
});

describe("a source type that a feature brings", () => {
  it("goes from the config to the map, the legend, the click and the address", async () => {
    window.history.replaceState(null, "", "/?l=a:min=5");
    const { ctx } = await start("one");
    const [layer] = ctx.map.dataGroup.getLayers().getArray();
    const drawn = () => (layer as import("ol/layer/Vector").default).getSource()!.getFeatures().length;
    expect(drawn()).toBe(1);
    const inst = ctx.store.get().layers[0]!;
    const cfg = ctx.config.layers.get("a")!;
    const request = { cfg, inst, when: ctx.store.get().when, app: ctx.config.app };
    expect(ctx.registry.legend("pins")!(request)).toEqual({ caption: "1 pins" });
    ctx.store.update((s) => ({ ...s, layers: [{ ...inst, extra: { min: "8" } }] }));
    expect(drawn()).toBe(0);
    await vi.waitFor(() => expect(window.location.search).toContain("a:min=8"), 3000);
  });

  it("without its feature the layer says so, and the others are drawn", async () => {
    sites["one"] = site("One", [pins("a"), pins("odd", {}, { type: "unheard-of" })]);
    window.history.replaceState(null, "", "/?l=odd&l=a");
    const { ctx } = await start("one");
    expect(ctx.map.dataGroup.getLayers().getLength()).toBe(1);
    expect(ctx.status.list().map((m) => [m.level, m.text])).toEqual([
      ["error", expect.stringContaining('"unheard-of"')],
    ]);
  });

  it("can draw tiles with what the public entry gives: loaded in order, or painted in our colours", async () => {
    const tiles = (id: string, type: string) =>
      pins(id, { style: { palette: "p", min: 0, max: 9 } }, { type, url: `/${id}/`, time: { step: "P1D" } });
    sites["one"] = site("One", [tiles("plain", "own-plain"), tiles("painted", "own-painted")]);
    sites["one"]["config/palettes.json"] = { palettes: [{ id: "p", swatch: ["#000000", "#ffffff"] }] };
    const loads: string[] = [];
    const own: Feature = {
      id: "own-tiles",
      setup(api) {
        const urlOf = (cfg: LayerConfig) => (cfg.source as unknown as { url: string }).url;
        api.source("own-plain", (cfg, _inst, _when, ctx) => {
          if (!isCorsHost(ctx.app, urlOf(cfg))) throw new Error("not ours to read");
          const source = new XYZ({ url: `${urlOf(cfg)}{z}/{x}/{y}.png` });
          const layer = new TileLayer({ source });
          return { layer, update() {}, dispose: focusTiles(source, layer, ctx) };
        });
        api.source(
          "own-painted",
          (cfg, inst, when, ctx) =>
            repaintedLayer(cfg, inst, when, ctx, {
              maxZoom: 3,
              hostUrl: urlOf(cfg),
              request: async ({ z, x, y }) => ({
                url: `${urlOf(cfg)}${z}/${x}/${y}`,
                decode: (r) => r,
                load: async () => (loads.push(`${z}/${x}/${y}`), new Uint8ClampedArray(256 * 256 * 4)),
              }),
            }),
          { repainted: true },
        );
      },
    };
    const { ctx } = await start("one", { features: [...standard(), own] });
    for (const id of ["plain", "painted"]) add(ctx, id);
    expect(ctx.status.list()).toEqual([]);
    const [, painted] = ctx.map.dataGroup.getLayers().getArray() as TileLayer<XYZ>[];
    const tile = painted!.getSource()!.getTile(1, 1, 0, 1, painted!.getSource()!.getProjection()!);
    tile.load();
    await vi.waitFor(() => expect(loads).toEqual(["1/1/0"]));
  });

  it("shows on the page what was said while the portal started", async () => {
    sites["one"] = site("One", [pins("odd", {}, { type: "unheard-of" })]);
    window.history.replaceState(null, "", "/?l=odd");
    const { mount } = await start("one");
    const status = shellRoot(mount).querySelector("mp-status")!;
    await (status as unknown as { updateComplete: Promise<unknown> }).updateComplete;
    expect(status.shadowRoot!.querySelector('[role="status"]')!.textContent).toContain('"unheard-of"');
  });
});

describe("map tools", () => {
  it("are named buttons with their shortcut, and the shortcut runs them", async () => {
    window.history.replaceState(null, "", "/?l=a");
    const { mount, ctx } = await start("one");
    const bar = shellRoot(mount).querySelector("mp-map-tools")!;
    await (bar as unknown as { updateComplete: Promise<unknown> }).updateComplete;
    const button = bar.shadowRoot!.querySelector<HTMLButtonElement>("button")!;
    expect(button.getAttribute("aria-label")).toBe("Hide every pin");
    expect(button.title).toBe("Hide every pin (h)");
    expect(button.getAttribute("aria-keyshortcuts")).toBe("h");
    button.click();
    expect(ctx.store.get().layers).toEqual([]);
    add(ctx, "a");
    press("h");
    expect(ctx.store.get().layers).toEqual([]);
  });

  it("show nothing when no feature brings one", async () => {
    sites["one"] = site("One", []);
    const { mount } = await start("one", { features: standard() });
    const bar = shellRoot(mount).querySelector("mp-map-tools")!;
    await (bar as unknown as { updateComplete: Promise<unknown> }).updateComplete;
    expect(bar.shadowRoot!.querySelector("button, [role]")).toBeNull();
  });
});

describe("messages about a layer", () => {
  it("putting it in the cart does not take away that it failed", async () => {
    const downloads = [{ id: "d", label: "D", url: "https://files.test/a" }];
    sites["one"] = site("One", [pins("a", { downloads })]);
    window.history.replaceState(null, "", "/?l=a");
    const { ctx } = await start("one");
    const [inst] = ctx.store.get().layers;
    ctx.status.push({ level: "error", text: "Pins a: could not load", uid: inst!.uid });
    const cart = ctx.registry.layerTools().find((t) => t.id === "cart")!;
    cart.run(ctx, inst!, ctx.config.layers.get("a")!, document.body);
    expect(ctx.status.list().map((e) => e.text)).toEqual([
      "Pins a: could not load",
      expect.stringContaining("Added to cart"),
    ]);
  });
});

describe("a feature whose parts break takes nothing else with it", () => {
  const boom = (): never => {
    throw new Error("boom");
  };
  /** Starts a portal with a layer of the type "frail" beside one with pins, and what `setup` adds to it. */
  async function startFrail(setup: (api: PortalApi) => void, search = "?l=bad&l=good") {
    sites["one"] = site("One", [pins("bad", {}, { type: "frail" }), pins("good")]);
    window.history.replaceState(null, "", `/${search}`);
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const frail: Feature = {
      id: "frail",
      setup(api) {
        api.source("frail", () => ({ layer: new VectorLayer(), update() {} }));
        setup(api);
      },
    };
    const started = await start("one", { features: [...standard(), pinsFeature(), frail] });
    /** What the console heard about the feature's parts. */
    const heard = () => errors.mock.calls.map((c) => String(c[0]));
    return { ...started, heard };
  }
  const rendered = async (el: Element) => {
    await (el as unknown as { updateComplete: Promise<unknown> }).updateComplete;
    return el.shadowRoot!;
  };
  const statusOf = ({ status }: Portal["ctx"]) => status.list().map((e) => [e.level, e.text]);

  it.each<[string, () => unknown]>([
    ["that throws", boom],
    ["with a list that is none", () => ({ classes: { breaks: "red" } })],
    ["with a class that is none", () => ({ classes: { breaks: [null] } })],
    ["with a text that is none", () => ({ caption: Symbol("s") })],
  ])("a legend %s: its own layer says so, the others keep theirs", async (_what, build) => {
    const { mount, ctx, heard } = await startFrail((api) => api.legend("frail", build as LegendBuilder));
    const legend = shellRoot(mount).querySelector("mp-legend")!;
    (await rendered(legend)).querySelector<HTMLElement>('.toggle[aria-expanded="false"]')?.click();
    const text = async (uid: string) => {
      ctx.store.update((s) => ({ ...s, selected: uid }));
      const root = await rendered(legend);
      const open = [...root.querySelectorAll<HTMLElement>(".chip .name")];
      const name = open.find((b) => b.getAttribute("aria-controls") === `leg-${uid}`)!;
      if (name.getAttribute("aria-expanded") !== "true") name.click();
      return (await rendered(legend)).querySelector(`#leg-${uid}`)!.textContent;
    };
    const [bad, good] = ctx.store.get().layers.map((l) => l.uid) as [string, string];
    expect(await text(bad)).toContain("The legend of this layer could not be made.");
    expect(await text(good)).toContain("1 pins");
    expect(await text(bad)).toContain("could not be made");
    expect(heard()).toEqual([expect.stringMatching(/legend for source type "frail".*feature "frail"/)]);
  });

  it("a layer tool: the row keeps the others, and a button that fails says so", async () => {
    const { mount, ctx } = await startFrail((api) => {
      const tool = { label: "Broken", icon: "help", scope: "layer" } as const;
      api.tool({ ...tool, id: "no-idea", applies: boom, run() {} });
      api.tool({ ...tool, id: "no-luck", applies: () => true, run: boom });
      api.tool({ ...tool, id: "later", applies: () => true, run: async () => boom() });
    });
    await ctx.shell.openPanel("layers");
    const panel = await rendered(shellRoot(mount).querySelector("mp-layers-panel")!);
    const section = await rendered(panel.querySelector("mp-active-section")!);
    const buttons = [...section.querySelectorAll<HTMLElement>("[data-tool]")];
    const ids = new Set(buttons.map((b) => b.dataset["tool"]));
    expect(ids).toEqual(new Set(["no-luck", "later"]));
    for (const id of ["no-luck", "later"]) buttons.find((b) => b.dataset["tool"] === id)!.click();
    await Promise.resolve();
    expect(statusOf(ctx)).toEqual([
      ["error", "Broken: this did not work (boom)"],
      ["error", "Broken: this did not work (boom)"],
    ]);
  });

  it("a map tool: its button and its shortcut say that it did not work", async () => {
    const { mount, ctx } = await startFrail((api) =>
      api.tool({ id: "bad", label: "Broken", icon: "help", key: "x", run: boom }),
    );
    const tools = await rendered(shellRoot(mount).querySelector("mp-map-tools")!);
    tools.querySelector<HTMLElement>('[data-tool="bad"]')!.click();
    press("x");
    expect(statusOf(ctx)).toHaveLength(2);
    expect(statusOf(ctx)[0]).toEqual(["error", "Broken: this did not work (boom)"]);
    press("h"); // the pins' own tool
    expect(ctx.store.get().layers.map((l) => l.id)).toEqual(["bad"]);
  });

  it.each<[string, Partial<PanelDef>]>([
    ["cannot count", { count: { mode: "icon", get: boom } }],
    ["cannot be listened to", { count: { mode: "badge", get: () => 1, subscribe: boom } }],
  ])("a panel that %s keeps its button, and the shell goes on", async (_what, over) => {
    const { mount, ctx } = await startFrail((api) =>
      api.panel({ id: "bad", label: "Broken", icon: "help", tag: "x-counted", order: 1, ...over }),
    );
    expect(railIds(mount)).toContain("bad");
    expect(railIds(mount)).toContain("layers");
    add(ctx, "good");
    await ctx.shell.openPanel("help");
    expect(ctx.shell.open).toBe("help");
  });

  class Restless extends HTMLElement {
    updateComplete = Promise.reject(new Error("boom"));
  }
  /** Draws itself well the first time. */
  class Later extends LitElement {
    broken = false;
    override render() {
      return this.broken ? boom() : "Here I am";
    }
  }
  it("a panel that cannot draw itself again says so once, and can be tried again", async () => {
    if (!customElements.get("x-breaks-later")) customElements.define("x-breaks-later", Later);
    const { mount, ctx, heard } = await startFrail((api) =>
      api.panel({ id: "bad", label: "Broken", icon: "help", tag: "x-breaks-later", order: 1 }),
    );
    const drawer = () => shellRoot(mount).querySelector(".drawer-body")!;
    const panel = () => drawer().querySelector<Later>("x-breaks-later");
    await ctx.shell.openPanel("bad");
    const first = panel()!;
    first.requestUpdate();
    await rendered(first);
    expect(heard()).toEqual([]);
    first.broken = true;
    for (let times = 0; times < 3; times++) {
      first.requestUpdate();
      await first.updateComplete;
    }
    await settled({ ctx } as Portal);
    expect(heard()).toEqual([expect.stringContaining('Panel "bad" broke')]);
    expect(drawer().querySelector('[role="alert"]')?.textContent).toContain("could not be shown");
    expect(panel()).toBeNull();
    await ctx.shell.openPanel(null);
    await ctx.shell.openPanel("bad");
    first.requestUpdate(); // the broken one is gone, but something may still hold it
    await first.updateComplete;
    await settled({ ctx } as Portal);
    expect(panel()?.shadowRoot?.textContent).toContain("Here I am");
    expect(drawer().querySelector('[role="alert"]')).toBeNull();
  });

  /** The innermost part breaks when it is told to, at once or later. */
  class Whole extends LitElement {
    override render() {
      return html`<p><x-part-middle></x-part-middle></p>`;
    }
  }
  class Middle extends LitElement {
    override render() {
      return html`<x-part-inner></x-part-inner>`;
    }
  }
  class Inner extends LitElement {
    static broken = false;
    override render() {
      return Inner.broken ? boom() : "Here I am";
    }
  }
  it.each(["at once", "later"])("a part deep in a panel that cannot draw itself, %s", async (when) => {
    const parts = { "x-part-whole": Whole, "x-part-middle": Middle, "x-part-inner": Inner };
    for (const [tag, part] of Object.entries(parts))
      if (!customElements.get(tag)) customElements.define(tag, part);
    const { mount, ctx, heard } = await startFrail((api) =>
      api.panel({ id: "bad", label: "Broken", icon: "help", tag: "x-part-whole", order: 1 }),
    );
    const drawer = () => shellRoot(mount).querySelector(".drawer-body")!;
    Inner.broken = when === "at once";
    await ctx.shell.openPanel("bad");
    await settled({ ctx } as Portal);
    if (when === "later") {
      const middle = drawer().querySelector("x-part-whole")!.shadowRoot!.querySelector("x-part-middle")!;
      const inner = middle.shadowRoot!.querySelector<Inner>("x-part-inner")!;
      expect(inner.shadowRoot!.textContent).toContain("Here I am");
      Inner.broken = true;
      inner.requestUpdate();
      await inner.updateComplete;
      await settled({ ctx } as Portal);
    }
    expect(heard()).toEqual([expect.stringContaining('Panel "bad" broke')]);
    expect(drawer().querySelector('[role="alert"]')?.textContent).toContain("could not be shown");
    Inner.broken = false;
    await ctx.shell.openPanel(null);
    await ctx.shell.openPanel("bad");
    expect(drawer().querySelector("x-part-whole")).not.toBeNull();
  });

  class Shy extends HTMLElement {
    focusFirst = boom;
    override textContent = "Here I am";
  }
  it.each<[string, Partial<PanelDef>, string]>([
    ["has no element", {}, "could not be shown"],
    ["cannot be loaded", { load: () => Promise.reject(new Error("offline")) }, "could not be shown"],
    ["cannot even start to load", { load: boom }, "could not be shown"],
    ["cannot draw itself", { tag: "x-restless" }, "could not be shown"],
    ["cannot take the focus", { tag: "x-shy" }, ""],
  ])("a panel that %s", async (_what, over, says) => {
    if (!customElements.get("x-restless")) customElements.define("x-restless", Restless);
    if (!customElements.get("x-shy")) customElements.define("x-shy", Shy);
    const { mount, ctx } = await startFrail((api) =>
      api.panel({ id: "bad", label: "Broken", icon: "help", tag: "x-missing", order: 1, key: "x", ...over }),
    );
    await ctx.shell.openPanel("bad");
    expect(ctx.shell.open).toBe("bad");
    const drawer = shellRoot(mount).querySelector(".drawer-body")!;
    await settled({ ctx } as Portal);
    if (says) expect(drawer.querySelector('[role="alert"]')?.textContent).toContain(says);
    else expect(drawer.querySelector('[role="alert"]')).toBeNull();
    await ctx.shell.openPanel("layers");
    expect(shellRoot(mount).querySelector("mp-layers-panel")).not.toBeNull();
    expect(shellRoot(mount).querySelector('.drawer-body [role="alert"]')).toBeNull();
  });

  it.each<[string, () => string | Promise<string>]>([
    ["throws", boom],
    ["fails later", () => Promise.reject(new Error("boom"))],
    ["never answers", () => new Promise<string>(() => {})],
  ])(
    "an availability check that %s leaves its layer on offer, and hides no other answer",
    async (_what, check) => {
      // With both layers off: one that is on can always be switched off, whatever the check says.
      const { mount, ctx } = await startFrail((api) => {
        api.availability({ type: "frail", check });
        api.availability({ type: "pins", check: () => "Closed for the season" });
      }, "");
      expect(ctx.store.get().layers).toEqual([]);
      await ctx.shell.openPanel("layers");
      const panel = shellRoot(mount).querySelector("mp-layers-panel")!;
      await rendered(panel);
      await new Promise((done) => setTimeout(done));
      const root = await rendered(panel);
      const pick = (id: string) => root.querySelector<HTMLButtonElement>(`button.pick[data-layer="${id}"]`)!;
      expect(pick("good").title).toBe("Closed for the season");
      expect(pick("good").disabled).toBe(true);
      expect(pick("bad").disabled).toBe(false);
      pick("bad").click();
      expect(ctx.store.get().layers.map((l) => l.id)).toEqual(["bad"]);
    },
  );

  it("an availability answer about an earlier window says nothing about this one", async () => {
    const answers = new Map<string, (reason: string | null) => void>();
    const { mount, ctx } = await startFrail(
      (api) =>
        api.availability({
          type: "pins",
          check: (_cfg, { when }) => new Promise((give) => answers.set(when.end, give)),
        }),
      "",
    );
    const show = (end: string) => ctx.store.update((s) => setWhen(s, dayWindow(end)));
    show("2026-12-01");
    await ctx.shell.openPanel("layers");
    const panel = shellRoot(mount).querySelector("mp-layers-panel")!;
    await rendered(panel);
    show("2026-12-02");
    await rendered(panel);
    const answer = async (end: string, reason: string | null) => {
      answers.get(end)!(reason);
      await new Promise((done) => setTimeout(done));
      const root = await rendered(panel);
      return root.querySelector<HTMLButtonElement>('button.pick[data-layer="good"]')!.disabled;
    };
    expect(await answer("2026-12-01", "Closed on the 1st")).toBe(false);
    expect(await answer("2026-12-02", "Closed on the 2nd")).toBe(true);
  });

  it("an address field: the others are still read and written", async () => {
    window.history.replaceState(null, "", "/");
    const { ctx, heard } = await startFrail((api) =>
      api.urlField({ key: "bad", encode: boom, decode: boom }),
    );
    expect(ctx.store.get().layers.map((l) => l.id)).toEqual(["bad", "good"]);
    ctx.store.update((s) => ({
      ...s,
      layers: s.layers.map((l) => ({ ...l, opacity: 0.5, extra: { min: "3" } })),
    }));
    await vi.waitFor(() => expect(window.location.search).toContain("good:o=50:min=3"));
    expect(heard()).toEqual([expect.stringMatching(/URL field "bad".*feature "frail"/)]);
    const { portal } = { portal: portals.pop()! };
    portal.dispose();
    window.history.replaceState(null, "", "/?l=good:o=50:bad=1:min=3");
    const again = await start("one", {
      features: [
        ...standard(),
        pinsFeature(),
        { id: "frail", setup: (api) => api.urlField({ key: "bad", encode: boom, decode: boom }) },
      ],
    });
    expect(again.ctx.store.get().layers).toMatchObject([{ id: "good", opacity: 0.5, extra: { min: "3" } }]);
  });

  it("a layer that cannot follow a change says so, and the others follow it", async () => {
    const { ctx } = await startFrail(() => {});
    const layers = ctx.map.dataGroup.getLayers().getArray();
    expect(layers).toHaveLength(2);
    sites["two"] = site("Two", [pins("stuck", {}, { type: "stuck" }), pins("good")]);
    const two = await start("two", {
      id: "two",
      urlSync: false,
      features: [
        ...standard(),
        pinsFeature(),
        {
          id: "stuck",
          setup: (api) => api.source("stuck", () => ({ layer: new VectorLayer(), update: boom })),
        },
      ],
    });
    for (const id of ["stuck", "good"]) add(two.ctx, id);
    two.ctx.store.update((s) => ({ ...s, layers: s.layers.map((l) => ({ ...l, opacity: 0.25 })) }));
    expect(statusOf(two.ctx)).toEqual([["error", "Pins stuck: boom"]]);
    const drawn = two.ctx.map.dataGroup.getLayers().getArray();
    expect(drawn.map((l) => l.getOpacity())).toEqual([0.25, 0.25]);
  });
});

describe("the window that the map drew", () => {
  const minute = { min: 60, max: 1440 };
  const timed = (id: string, window: object) =>
    pins(
      id,
      { downloads: [{ id: "d", label: "D", url: `https://files.test/${id}?{start}/{end}` }] },
      { type: "timed", time: { step: "PT10M", window } },
    );
  const drawn = vi.fn();
  /** The window that a click asked about, by layer. */
  const clicked = new Map<string, string>();
  /** Says which window it was asked about, wherever it is asked. */
  const saysWhen: Feature = {
    id: "says-when",
    setup(api) {
      api.source("timed", (cfg, _inst, when) => {
        drawn(cfg.id, whenText(when));
        return { layer: new VectorLayer(), update: (_i, next) => drawn(cfg.id, whenText(next)) };
      });
      api.legend("timed", ({ when }) => ({ caption: `legend ${whenText(when)}` }));
      api.identify({
        id: "when",
        gives: "value",
        applies: (cfg) => (cfg.source as { type: string }).type === "timed",
        identify: ({ cfg, when }) => {
          clicked.set(cfg.id, whenText(when));
          return answerOf([{ value: 1 }]);
        },
      });
    },
  };
  const spaces = (text: string | null | undefined) => (text ?? "").replace(/\s+/g, " ").trim();
  const drawnAgain = async (el: Element) => {
    for (let i = 0; i < 3; i++) {
      await new Promise((done) => setTimeout(done));
      await (el as unknown as { updateComplete: Promise<unknown> }).updateComplete;
    }
    return el.shadowRoot!;
  };

  /** Everything that says which window the map shows of a layer. */
  async function everyone({ mount, ctx }: Awaited<ReturnType<typeof start>>, id: string) {
    const cfg = ctx.config.layers.get(id)!;
    const inst = ctx.store.get().layers.find((l) => l.id === id)!;
    ctx.store.update((s) => ({ ...s, selected: inst.uid }));

    const legend = shellRoot(mount).querySelector("mp-legend")!;
    (await drawnAgain(legend)).querySelector<HTMLElement>('.toggle[aria-expanded="false"]')?.click();
    const name = `.name[aria-controls="leg-${inst.uid}"][aria-expanded="false"]`;
    (await drawnAgain(legend)).querySelector<HTMLElement>(name)?.click();
    const scale = (await drawnAgain(legend)).querySelector(`#leg-${inst.uid}`)?.textContent;

    const popup = shellRoot(mount).querySelector<MpPointPopup>("mp-point-popup")!;
    await popup.open({ lonLat: [0, 0], source: "click", pixel: [5, 5], resolution: 1000 });
    const rows = [...(await drawnAgain(popup)).querySelectorAll("li")].map((li) => spaces(li.textContent));

    const tag = Object.assign(new MpDateTag(), { ctx, layer: cfg, inst });
    mount.append(tag);
    (await drawnAgain(tag)).querySelector<HTMLElement>("button.date-tag")!.click();
    const why = (await drawnAgain(tag)).querySelector("#why")?.textContent;
    tag.remove();

    openInfo(ctx, cfg, inst.uid);
    const info =
      shellRoot(mount).querySelector("mp-info-dialog") ?? document.querySelector("mp-info-dialog")!;
    const services = (await drawnAgain(info)).querySelector(".services")?.textContent;
    info.remove();

    const before = ctx.store.get();
    studyLayerTool.run(ctx, inst, cfg, mount);
    const copy = ctx.store.get().layers.find((l) => l.id === id && l.when)!;
    ctx.store.update(() => before);
    ctx.cart.clear();
    return {
      legend: spaces(scale),
      popup: rows.find((row) => row.includes(cfg.title)),
      clicked: clicked.get(id),
      dateTag: spaces(why),
      info: spaces(services),
      studyCopy: whenText(copy.when!),
      download: linksFor(ctx, inst, cfg)[0]!.url,
      cart: addDefaultToCart(ctx, inst, cfg),
    };
  }

  beforeEach(() => {
    drawn.mockClear();
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-14T12:34:00Z") });
    sites["one"] = site("One", [
      timed("hours", { minute }),
      timed("both", { minute, day: { min: 1, max: 9 } }),
    ]);
    // Both are said to have ended before, so that the dates have something to say.
    const over = { start: "2020-01-01", latest: "2026-12-01" };
    sites["one"]["snapshots/latest.json"] = { layers: { hours: over, both: over } };
  });
  afterEach(() => vi.useRealTimers());

  it.each([
    ["a step", "2026-12-14T12:47:00Z", "2026-12-14 12:40 UTC"],
    ["midnight UTC", "2026-12-15T00:10:00Z", null],
    ["two days", "2026-12-16T12:00:00Z", "2026-12-14 23:59 UTC"],
  ])("is the one that everybody means, also once the clock is %s further", async (_what, later, next) => {
    window.history.replaceState(null, "", "/?l=hours&l=both&d=2026-12-14,3d");
    const one = await start("one", { features: [...standard(), saysWhen] });
    const [hours, both] = [await everyone(one, "hours"), await everyone(one, "both")];
    const [last, day] = ["24 hours to 2026-12-14 12:30 UTC", "2026-12-12 to 2026-12-14"];
    expect(drawn.mock.calls).toEqual(
      expect.arrayContaining([
        ["hours", last],
        ["both", day],
      ]),
    );
    expect(hours).toMatchObject({
      legend: expect.stringContaining(`legend ${last}`),
      popup: expect.stringContaining(last),
      clicked: last,
      dateTag: expect.stringContaining("24 hours to 14 Dec 2026 12:30 UTC"),
      info: expect.stringContaining("24 hours to 14 Dec 2026 12:30 UTC"),
      studyCopy: last,
      download: "https://files.test/hours?2026-12-13T12:30Z/2026-12-14T12:30Z",
      cart: expect.stringContaining(last),
    });
    expect(both).toMatchObject({
      legend: expect.stringContaining(`legend ${day}`),
      popup: expect.stringContaining(day),
      clicked: day,
      dateTag: expect.stringContaining("12 Dec 2026 to 14 Dec 2026"),
      studyCopy: day,
      download: "https://files.test/both?2026-12-12/2026-12-14",
    });

    vi.setSystemTime(new Date(later));
    drawn.mockClear();
    expect(await everyone(one, "hours")).toEqual(hours);
    expect(await everyone(one, "both")).toEqual(both);
    expect(drawn.mock.calls.filter(([, when]) => when !== last && when !== day)).toEqual([]);

    // Something else is asked for: the map draws the newest, and they all move along.
    one.ctx.store.update((s) => setWhen(s, dayWindow("2026-12-14", 5)));
    const now = drawn.mock.calls.findLast(([id]) => id === "hours")![1] as string;
    if (next) expect(now).toBe(`24 hours to ${next}`);
    expect(now).not.toBe(last);
    expect(await everyone(one, "hours")).toMatchObject({
      legend: expect.stringContaining(`legend ${now}`),
      popup: expect.stringContaining(now),
      clicked: now,
      studyCopy: now,
      cart: expect.stringContaining(now),
    });
  });
});

describe("the user's key in an error of a feature", () => {
  const KEY = "the user's+key";
  /** Quotes the key where an error can hold one: in its text, so in its stack, and in what caused it. */
  const boom = (): never => {
    const first = new Error(`plain ${KEY}`, { cause: `asked ?k=${encodeURIComponent(KEY)}` });
    const cause = new AggregateError([first], "tried once");
    throw new Error(`HTTP 500 for https://k.test/a?k=${encodeURIComponent(KEY)}`, { cause });
  };
  /** Draws itself well the first time. */
  class Later extends LitElement {
    broken = false;
    override render() {
      return this.broken ? boom() : html`<p>Here I am</p>`;
    }
  }
  const later = (mount: HTMLElement) => shellRoot(mount).querySelector<Later>("x-later")!;
  const drawAgain = async ({ mount, ctx }: Awaited<ReturnType<typeof start>>) => {
    await ctx.shell.openPanel("bad");
    expect(later(mount).shadowRoot?.textContent).toContain("Here I am");
    later(mount).broken = true;
    later(mount).requestUpdate();
  };
  const openLegend = async ({ mount, ctx }: Awaited<ReturnType<typeof start>>) => {
    const legend = shellRoot(mount).querySelector("mp-legend")!;
    const rendered = () => (legend as unknown as { updateComplete: Promise<unknown> }).updateComplete;
    await rendered();
    legend.shadowRoot!.querySelector<HTMLElement>('.toggle[aria-expanded="false"]')?.click();
    ctx.store.update((s) => ({ ...s, selected: s.layers[0]!.uid }));
    await rendered();
    legend.shadowRoot!.querySelector<HTMLElement>('.chip .name[aria-expanded="false"]')?.click();
    await rendered();
  };

  it.each<[string, (api: PortalApi) => void, (started: Awaited<ReturnType<typeof start>>) => unknown]>([
    ["a legend", (api) => api.legend("frail", boom), openLegend],
    [
      "a button",
      (api) => api.tool({ id: "bad", label: "Broken", icon: "help", key: "x", run: boom }),
      () => press("x"),
    ],
    [
      "a panel",
      (api) => {
        const count = { mode: "badge", get: boom } as const;
        api.panel({ id: "bad", label: "Broken", icon: "help", tag: "x-bad", order: 1, count });
      },
      () => {},
    ],
    [
      "a panel that draws itself again",
      (api) => {
        if (!customElements.get("x-later")) customElements.define("x-later", Later);
        api.panel({ id: "bad", label: "Broken", icon: "help", tag: "x-later", order: 1 });
      },
      drawAgain,
    ],
    [
      "an availability check",
      (api) => api.availability({ type: "frail", check: boom }),
      ({ ctx }) => ctx.shell.openPanel("layers"),
    ],
    ["an address field", (api) => api.urlField({ key: "bad", encode: () => "", decode: boom }), () => {}],
    [
      "something that follows the state",
      () => {},
      ({ ctx }) => {
        ctx.store.subscribe(boom);
        const heard = vi.fn();
        ctx.store.subscribe(heard);
        // Nobody catches what comes out of an update: thrown, it would reach the console as it is.
        expect(() => add(ctx, "bad2")).not.toThrow();
        expect(heard, "the others still hear of the change").toHaveBeenCalled();
      },
    ],
    [
      "something that follows the user's own layers",
      () => {},
      ({ ctx }) => {
        const { store, clear, add: put } = userDataTools(ctx.map)!.data;
        store.subscribe(boom);
        expect(() => put({ title: "Mine", kind: "geojson" })).not.toThrow();
        clear();
      },
    ],
    [
      "cleaning up",
      (api) => api.source("frail2", () => ({ layer: new VectorLayer(), update() {}, dispose: boom })),
      ({ ctx }) => {
        add(ctx, "bad2");
        abort.abort();
      },
    ],
  ])("does not reach the console: %s", async (_what, setup, use) => {
    abort = new AbortController();
    localStorage.setItem("mp.serviceKeys.v1", JSON.stringify({ keyed: KEY }));
    sites["one"] = {
      ...site(
        "One",
        [pins("bad", { service: "keyed" }, { type: "frail" }), pins("bad2", {}, { type: "frail2" })],
        { userDataFile: "userdata.json" },
      ),
      "config/userdata.json": demoUserData,
    };
    window.history.replaceState(null, "", "/?l=bad:bad=1");
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const frail: Feature = {
      id: "frail",
      setup(api) {
        api.source("frail", () => ({ layer: new VectorLayer(), update() {} }));
        setup(api);
      },
    };
    await use(await start("one", { features: [...standard(), frail], signal: abort.signal }));
    await vi.waitFor(() => expect(errors).toHaveBeenCalled());
    const written = errors.mock.calls.map((call) => inspect(call, { depth: null })).join();
    // Not a part of it either: what comes after the apostrophe was left over once.
    expect(written).not.toMatch(/user(?:'|%27)s|s(?:\+|%2B)key/i);
    // The rest is there for whoever looks into it.
    for (const part of ["https://k.test/a?k=[key]", "startPortal.test.ts", "tried once", "plain [key]"])
      expect(written).toContain(part);
  });
  let abort: AbortController;
});

describe("the panel that app.json opens at the start", () => {
  const LAZY = "x-lazy-panel";
  class Lazy extends HTMLElement {
    override textContent = "Here I am";
    focusFirst = () => this.dispatchEvent(new Event("focused", { bubbles: true, composed: true }));
  }
  class Undrawn extends HTMLElement {
    updateComplete = Promise.reject(new Error("boom"));
  }
  beforeEach(() => {
    if (!customElements.get(LAZY)) customElements.define(LAZY, Lazy);
    if (!customElements.get("x-undrawn")) customElements.define("x-undrawn", Undrawn);
  });

  /** Starts with `defaultPanel` set to a panel of a feature, or to another id. */
  async function startWith(over: Partial<PanelDef>, id = "own") {
    sites["one"] = site("One", [pins("a", { attribution: "Test, https://a.test" })], {
      ui: { defaultPanel: id },
    });
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const own: Feature = {
      id: "own",
      setup: (api) => api.panel({ id: "own", label: "Own", icon: "help", tag: LAZY, order: 1, ...over }),
    };
    const mount = newMount();
    const focused = vi.fn();
    mount.addEventListener("focused", focused);
    const started = await start("one", { mount, features: [...standard(), pinsFeature(), own] });
    const drawer = async () => {
      await new Promise((done) => setTimeout(done));
      await settled(started.portal);
      const el = shellRoot(mount).querySelector<HTMLElement>("#drawer")!;
      return el.hidden ? null : el;
    };
    return { ...started, drawer, focused, errors };
  }
  /** A `load` that waits for the test. */
  function byHand() {
    let done!: () => void;
    const loaded = new Promise<void>((resolve) => (done = resolve));
    return { load: vi.fn(() => loaded), done };
  }

  it("is there at once when its code is, and otherwise once that has loaded; the focus stays", async () => {
    const ready = await startWith({});
    expect(ready.ctx.shell.open).toBe("own");
    expect((await ready.drawer())?.textContent).toContain("Here I am");
    ready.portal.dispose();

    const { load, done } = byHand();
    const { ctx, drawer, focused } = await startWith({ load });
    expect(load).toHaveBeenCalledTimes(1);
    expect(await drawer()).toBeNull();
    done();
    expect((await drawer())?.textContent).toContain("Here I am");
    expect(ctx.shell.open).toBe("own");
    expect(focused).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(document.body);
    await ctx.shell.openPanel("own", false);
    expect(focused).toHaveBeenCalled();
  });

  it.each<[string, Partial<PanelDef>]>([
    ["has no element", { tag: "x-missing" }],
    ["cannot be loaded", { load: () => Promise.reject(new Error("offline")) }],
    [
      "cannot even start to load",
      {
        load: () => {
          throw new Error("boom");
        },
      },
    ],
    ["cannot draw itself", { tag: "x-undrawn" }],
  ])("says so when it %s, and the others can be opened", async (_what, over) => {
    const { mount, ctx, drawer, errors } = await startWith(over);
    expect((await drawer())?.querySelector('[role="alert"]')?.textContent).toContain(
      "This panel could not be shown",
    );
    expect(errors.mock.calls.map(([said]) => String(said))).toEqual([
      expect.stringContaining('Panel "own" broke'),
    ]);
    await ctx.shell.openPanel("layers");
    expect((await drawer())?.querySelector('[role="alert"]')).toBeNull();
    expect(shellRoot(mount).querySelector("mp-layers-panel")).not.toBeNull();
  });

  it("stays away when the user was faster, or the portal has gone", async () => {
    const actions: [(s: Awaited<ReturnType<typeof startWith>>) => unknown, string | null][] = [
      [({ ctx }) => ctx.shell.openPanel("help"), "help"],
      [
        async ({ ctx }) => {
          await ctx.shell.openPanel("help");
          await ctx.shell.openPanel(null);
        },
        null,
      ],
      [({ mount }) => shellRoot(mount).querySelector<HTMLElement>('[data-action="full-map"]')!.click(), null],
      [({ portal }) => portal.dispose(), null],
    ];
    for (const [act, open] of actions) {
      const { load, done } = byHand();
      const started = await startWith({ load });
      await act(started);
      done();
      await new Promise((later) => setTimeout(later));
      expect(started.ctx.shell.open).toBe(open);
      expect(started.errors).not.toHaveBeenCalled();
      started.portal.dispose();
    }
  });

  it("does not open again when the portal is moved on the page, where the rest goes on as it was", async () => {
    const { mount, ctx } = await startWith({});
    const shell = shellRoot(mount);
    const later = () => new Promise((done) => setTimeout(done));
    await ctx.shell.openPanel(null);
    await later();
    const need = () => ctx.scope.root.style.getPropertyValue("--mp-attr-need");
    add(ctx, "a");
    await later();
    expect(need()).not.toBe("");
    const bar = shell.querySelector<MpDatebar>("mp-datebar")!;
    bar.fromOpen = true;
    document.body.appendChild(document.createElement("main")).append(mount);
    await later();
    expect(ctx.shell.open).toBeNull();
    expect(need(), "room for the credits").not.toBe("");
    expect(bar.fromOpen).toBe(true);
    ctx.cart.add({ label: "X", url: "https://data.test/x", filename: "x", method: "file" });
    await later();
    expect(shell.querySelector('[data-panel="cart"]')!.textContent).toMatch(/1/);
  });

  it("can be a button that opens part of another panel, and in a narrow portal it stays closed", async () => {
    const { mount, ctx, drawer, portal } = await startWith({}, "active");
    expect((await drawer())?.querySelector("mp-layers-panel")).not.toBeNull();
    expect(ctx.shell.open).toBe("layers");
    const expanded = shellRoot(mount).querySelectorAll<HTMLElement>('[data-panel][aria-expanded="true"]');
    expect([...expanded].map((b) => b.dataset["panel"])).toEqual(["active"]);
    portal.dispose();
    vi.spyOn(window, "innerWidth", "get").mockReturnValue(390);
    const { load } = byHand();
    const phone = await startWith({ load });
    expect(await phone.drawer()).toBeNull();
    expect(load).not.toHaveBeenCalled();
  });
});

describe("starting", () => {
  it("says which feature took a name twice, and leaves the mount alone", async () => {
    const mount = newMount();
    const twice = start("one", { mount, features: [...standard(), pinsFeature(), pinsFeature()] });
    await expect(twice).rejects.toThrow('the feature "pins" is already registered');
    expect(mount.childElementCount).toBe(0);
  });

  it("refuses a second portal with the same id, or on the same address", async () => {
    await start("one");
    await expect(start("two")).rejects.toThrow("a second portal on a page needs an id");
    await expect(start("two", { id: "second" })).rejects.toThrow("urlSync: false");
    await expect(start("two", { id: "a b", urlSync: false })).rejects.toThrow('"a b"');
  });

  it("cleans up when the config cannot be loaded", async () => {
    const mount = newMount();
    const p = document.createElement("p");
    mount.append(p);
    await expect(start("missing", { mount })).rejects.toThrow("HTTP 404");
    expect([...mount.children]).toEqual([p]);
    await start("one", { mount }); // the id and the address are free
  });

  it("refuses a mount that is not there, or not in the page", async () => {
    const nowhere = { configUrl: "https://sites.test/one/config/", features: standard() };
    await expect(startPortal({ ...nowhere, mount: null as never })).rejects.toThrow("mount");
    const loose = document.createElement("div");
    await expect(startPortal({ ...nowhere, mount: loose })).rejects.toThrow("not in the page");
    expect(loose.childElementCount).toBe(0);
    expect(asked).toEqual([]);
  });

  it("can be called off with a signal, which frees the mount, the id and the address at once", async () => {
    held.add("/one/config/app.json"); // never arrives
    const mount = newMount();
    const abort = new AbortController();
    const starting = start("one", { mount, signal: abort.signal });
    expect(mount.querySelector(".mp-portal")).not.toBeNull();
    const why = new Error("the user went elsewhere");
    abort.abort(why);
    expect(mount.childElementCount).toBe(0);
    await expect(starting).rejects.toBe(why);
    expect(signals.get("/one/config/app.json")?.aborted).toBe(true);
    held.clear();
    const again = await start("one", { mount });
    expect(again.ctx.config.app.title).toBe("One");
  });

  it("starts nothing when the signal has aborted already, and the signal still works later", async () => {
    const mount = newMount();
    await expect(start("one", { mount, signal: AbortSignal.abort("no") })).rejects.toBe("no");
    expect([mount.childElementCount, asked]).toEqual([0, []]);
    const abort = new AbortController();
    const { portal } = await start("one", { mount, signal: abort.signal });
    abort.abort();
    expect(mount.childElementCount).toBe(0);
    expect(portal.ctx.scope.signal.aborted).toBe(true);
    portal.dispose(); // already gone
  });

  it.each<[string, string, { id?: string; urlSync?: boolean }, { id?: string; urlSync?: boolean }]>([
    ["the id", "a second portal on a page needs an id", { urlSync: false }, { urlSync: false }],
    ["a given id", 'there is a portal "x"', { id: "x", urlSync: false }, { id: "x" }],
    ["the address", "keeps its state in the address", { id: "x" }, { id: "y" }],
  ])(
    "stops when another portal took %s while its element was out of the page",
    async (_what, says, first, second) => {
      held.add("/one/config/app.json");
      const mount = newMount();
      const starting = start("one", { mount, ...first });
      const seen = expect(starting).rejects.toThrow(says);
      mount.remove();
      const other = await start("two", second);
      document.body.append(mount);
      release("/one/config/app.json");
      await seen;
      expect(document.querySelectorAll(".mp-portal")).toHaveLength(1);
      expect(other.mount.childElementCount).toBe(1);
      expect(other.ctx.scope.signal.aborted).toBe(false);
      expect(mount.childElementCount).toBe(0);
    },
  );

  it("stops when the page took its element away, and leaves the address to the next one", async () => {
    held.add("/one/config/app.json");
    window.history.replaceState(null, "", "/?l=a");
    const mount = newMount();
    const first = start("one", { mount });
    const seen = expect(first).rejects.toThrow("left the page");
    mount.remove();
    sites["other"] = site("Other", [pins("b")]);
    const { ctx } = await start("other");
    const search = window.location.search;
    release("/one/config/app.json");
    await seen;
    expect(window.location.search).toBe(search);
    expect(mount.childElementCount).toBe(0);
    expect(ctx.scope.signal.aborted).toBe(false);
  });

  it("gives up on a config that never arrives, and says which file", async () => {
    vi.useFakeTimers();
    try {
      held.add("/one/config/palettes.json");
      const mount = newMount();
      const seen = expect(start("one", { mount })).rejects.toThrow(
        /config\/palettes\.json: nothing within 15 s/,
      );
      await vi.advanceTimersByTimeAsync(15_000);
      await seen;
      expect(mount.childElementCount).toBe(0);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("starts without the snapshots when those never arrive", async () => {
    vi.useFakeTimers();
    try {
      held.add("/one/snapshots/latest.json").add("/one/snapshots/coverage.json");
      const starting = start("one");
      await vi.advanceTimersByTimeAsync(15_000);
      expect((await starting).ctx.config.app.title).toBe("One");
    } finally {
      vi.useRealTimers();
    }
  });

  it("looks for the snapshots beside the config folder", async () => {
    await start("one");
    expect(asked).toContain("/one/snapshots/latest.json");
  });
});

describe("dispose", () => {
  /** Counts listeners on `target` that were added and not taken off again. */
  function watchListeners(target: EventTarget) {
    const open = new Map<string, number>();
    const seen = new Map<unknown, Map<string, AbortSignal | undefined>>();
    const key = (type: string, o: unknown) =>
      `${type}:${typeof o === "object" && o ? Boolean((o as AddEventListenerOptions).capture) : Boolean(o)}`;
    const add = target.addEventListener.bind(target);
    const remove = target.removeEventListener.bind(target);
    vi.spyOn(target, "addEventListener").mockImplementation((type, fn, o) => {
      add(type, fn, o);
      const k = key(type, o);
      const mine = seen.get(fn) ?? new Map<string, AbortSignal | undefined>();
      seen.set(fn, mine);
      if (mine.has(k)) return;
      const signal = typeof o === "object" ? o.signal : undefined;
      mine.set(k, signal);
      open.set(type, (open.get(type) ?? 0) + 1);
      signal?.addEventListener("abort", () => mine.delete(k) && open.set(type, (open.get(type) ?? 0) - 1));
    });
    vi.spyOn(target, "removeEventListener").mockImplementation((type, fn, o) => {
      remove(type, fn, o);
      if (seen.get(fn)?.delete(key(type, o))) open.set(type, (open.get(type) ?? 0) - 1);
    });
    return () => Object.fromEntries([...open].filter(([, n]) => n !== 0));
  }

  it("leaves no element, listener, observer or timer behind", async () => {
    const onWindow = watchListeners(window);
    const onDocument = watchListeners(document);
    const observers = new Set<object>();
    const Real = window.ResizeObserver;
    vi.stubGlobal(
      "ResizeObserver",
      class extends Real {
        override observe(el: Element, o?: ResizeObserverOptions) {
          observers.add(this);
          super.observe(el, o);
        }
        override disconnect() {
          observers.delete(this);
          super.disconnect();
        }
      },
    );
    window.history.replaceState(null, "", "/?l=a");
    const { mount, portal, ctx } = await start("one");
    // Use it a little: open what listens on the page.
    for (const id of ["layers", "cart", "help", "pins", "basemaps", "active"]) await ctx.shell.openPanel(id);
    add(ctx, "a2");
    ctx.tour.start();
    expect(Object.keys(onWindow()).length).toBeGreaterThan(0);
    vi.useFakeTimers();
    try {
      ctx.status.push({ level: "info", text: "fades after a while" });
      ctx.store.update((s) => ({ ...s, layers: [] })); // the address is written after a pause
      portal.dispose();
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
    expect(mount.childElementCount).toBe(0);
    expect(onWindow()).toEqual({});
    expect(onDocument()).toEqual({});
    expect(observers.size).toBe(0);
    expect(ctx.map.map.getTargetElement()).toBeFalsy();
    expect(ctx.scope.signal.aborted).toBe(true);
    const search = window.location.search;
    add(ctx, "a");
    press("l");
    expect(window.location.search).toBe(search);
    expect(document.querySelector("[data-mp-portal]")).toBeNull();
    portal.dispose(); // a second time does nothing
  });

  /** A feature with a panel and a source type that say when they are taken away. */
  const noisy = (said: (what: string, portal: Portal["ctx"]["scope"]) => void, broken = false): Feature => ({
    id: "noisy",
    setup(api) {
      let scope: Portal["ctx"]["scope"];
      api.panel({
        id: "noisy",
        label: "Noisy",
        icon: "help",
        tag: "x-noisy",
        order: 1,
        count: {
          mode: "badge",
          get: () => 0,
          subscribe: (_fn, ctx) => {
            scope = ctx.scope;
            return () => said("shell", scope);
          },
        },
      });
      api.source("noisy", () => ({
        layer: new VectorLayer(),
        update() {},
        dispose() {
          said("layer", scope);
          if (broken) throw new Error("stuck");
        },
      }));
    },
  });
  const noisySite = () => {
    sites["one"] = site("One", [pins("x", {}, { type: "noisy" }), pins("y", {}, { type: "noisy" })]);
    window.history.replaceState(null, "", "/?l=x&l=y");
  };

  it("takes the shell away before the layers, while the portal is still whole", async () => {
    noisySite();
    const said: [string, boolean, boolean][] = [];
    const feature = noisy((what, { root, signal }) => said.push([what, root.isConnected, signal.aborted]));
    const { portal } = await start("one", { features: [...standard(), feature] });
    portal.dispose();
    expect(said).toEqual([
      ["shell", true, false],
      ["layer", true, false],
      ["layer", true, false],
    ]);
  });

  it("takes everything away also when a part cannot clean up, then says so", async () => {
    noisySite();
    const said: string[] = [];
    const { mount, portal, ctx } = await start("one", {
      features: [...standard(), noisy((what) => said.push(what), true)],
    });
    let error: unknown;
    try {
      portal.dispose();
    } catch (e) {
      error = e;
    }
    expect((error as AggregateError).errors.map(String)).toEqual(["Error: stuck", "Error: stuck"]);
    expect(said).toEqual(["shell", "layer", "layer"]);
    expect(mount.childElementCount).toBe(0);
    expect(ctx.scope.signal.aborted).toBe(true);
    expect(ctx.map.map.getTargetElement()).toBeFalsy();
    expect(() => portal.dispose()).not.toThrow();
    await start("one", { mount, features: standard() }); // everything is free again
  });

  it("lets nothing react to the state or the keys any more", async () => {
    const tiles = (id: string) => ({ id, title: id, url: `https://t.test/${id}/{z}/{x}/{y}`, maxZoom: 3 });
    sites["one"] = site("One", [pins("k", { service: "keyed" })], {
      basemaps: [tiles("light"), tiles("dark")],
      defaultBasemap: "light",
    });
    window.history.replaceState(null, "", "/?l=k");
    const { portal, ctx } = await start("one");
    const basemap = ctx.map.map.getLayers().item(0) as import("ol/layer/Tile").default;
    const setSource = vi.spyOn(basemap, "setSource");
    const layers = ctx.store.get().layers;
    // What still holds on to the keys must not matter: only the portal's own parts are looked at.
    const listeners = vi.spyOn(ctx.keys, "dispose").mockImplementation(() => {});
    portal.dispose();
    listeners.mockRestore();
    ctx.store.update((s) => ({ ...s, basemap: "dark" }));
    expect(setSource).not.toHaveBeenCalled();
    ctx.keys.set(ctx.config.services!.get("keyed")!, "a-new-key");
    expect(ctx.store.get().layers).toBe(layers);
    ctx.keys.dispose();
  });

  it("opens nothing afterwards, also when its code arrives late", async () => {
    sites["one"] = site("One", [pins("a")], { noticesFile: "notices.json", tourFile: "tour.json" });
    sites["one"]["config/notices.json"] = {
      notices: [{ id: "n", severity: "info", title: "T", text: "x", dismissible: true }],
    };
    sites["one"]["config/tour.json"] = {
      prompt: {},
      steps: [{ id: "s", title: "S", text: "x", target: [] }],
    };
    window.history.replaceState(null, "", "/?l=a");
    const { portal, ctx } = await start("one");
    const { root } = ctx.scope;
    ctx.tour.start(); // these load their code first
    portal.dispose();
    const [{ openKeyDialog }, { showPaletteWindow }] = await Promise.all([
      import("./ui/tools/mp-key-dialog"),
      import("./ui/tools/mp-palette-window"),
      import("./ui/mp-notices"),
      import("./ui/mp-tour"),
    ]);
    openKeyDialog(ctx, ctx.config.services!.get("keyed")!);
    showPaletteWindow(ctx, ctx.store.get().layers[0]!, ctx.config.layers.get("a")!);
    await new Promise((done) => setTimeout(done));
    expect([...root.children].map((el) => el.tagName)).not.toEqual(
      expect.arrayContaining([expect.stringMatching(/MP-(NOTICES|TOUR|KEY-DIALOG|PALETTE-WINDOW)/)]),
    );
  });
});
