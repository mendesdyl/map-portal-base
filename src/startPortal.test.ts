// @vitest-environment happy-dom
// Whole portals, two on one page: each with its own config, features and state, and each one gone for good
// after dispose().
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { pinsFeature } from "./fixtures/pinsFeature";
import { layerTools, standardPanels, standardSources, startPortal, type Feature, type Portal } from "./index";
import type { LayerConfig } from "./core/types";
import { addLayer } from "./core/actions";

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

beforeEach(() => {
  portals = [];
  asked = [];
  sites = {
    one: site("One", [pins("a"), pins("a2")]),
    two: site("Two", [pins("b", {}, { broken: true })]),
  };
  vi.stubGlobal("fetch", async (input: string | URL) => {
    const url = new URL(String(input));
    asked.push(url.pathname);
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

  it("a key press belongs to the portal it happened in, and to the first one outside both", async () => {
    const { one, two } = await startTwo();
    const opened = () => [one.ctx.shell.open, two.ctx.shell.open];
    await one.ctx.shell.openPanel(null);
    await two.ctx.shell.openPanel(null);
    press("b", two.mount.querySelector(".mp-map")!);
    await vi.waitFor(() => expect(opened()).toEqual([null, "about"]));
    press("b");
    await vi.waitFor(() => expect(opened()).toEqual(["basemaps", "about"]));
    press("Escape", two.mount.querySelector(".mp-map")!);
    await vi.waitFor(() => expect(opened()).toEqual(["basemaps", null]));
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
    const request = { cfg, inst, state: ctx.store.get(), app: ctx.config.app };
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
});
