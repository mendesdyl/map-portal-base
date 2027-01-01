import LayerGroup from "ol/layer/Group";
import VectorLayer from "ol/layer/Vector";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createStore, type Store } from "../core/store";
import type { AppState, Config, LayerConfig, LayerInstance, When } from "../core/types";
import { dayWindow, minuteWindow } from "../time/window";
import { createActiveSources } from "../services/activeSources";
import { createStatusBus } from "../services/status";
import { syncLayers } from "./layerSync";
import type { LayerContext, LayerFactory } from "./registry";

interface Built {
  type: string;
  when: When;
  ctx: LayerContext;
  layer: VectorLayer;
  update: ReturnType<typeof vi.fn>;
  dispose: ReturnType<typeof vi.fn>;
}
let built: Built[] = [];

const factories = new Map<string, LayerFactory>(
  ["arcgis-image", "xyz-time"].map((type) => [
    type,
    (_cfg, _inst, when, ctx) => {
      const b = { type, when, ctx, layer: new VectorLayer(), update: vi.fn(), dispose: vi.fn() };
      built.push(b);
      return { layer: b.layer, update: b.update, dispose: b.dispose };
    },
  ]),
);

const layer = {
  id: "a",
  title: "Alpha",
  source: { type: "arcgis-image", url: "https://a.test/" },
  service: "one",
  fallbacks: [{ service: "two", product: "p", source: { type: "xyz-time", url: "https://b.test/" } }],
} as unknown as LayerConfig;

const inst: LayerInstance = { uid: "u", id: "a", opacity: 0.5, visible: true };

function setup(
  cfg = layer,
  over: Partial<LayerContext> = {},
  before: (store: Store<AppState>) => void = () => {},
) {
  const config = {
    layers: new Map([
      ["a", cfg],
      ["odd", { id: "odd", title: "Odd", source: { type: "unheard-of" } } as unknown as LayerConfig],
    ]),
    services: new Map([
      ["one", { id: "one", shortName: "One" }],
      ["two", { id: "two", shortName: "Two" }],
    ]),
    app: { hosts: {} },
  } as unknown as Config;
  const store = createStore({ when: dayWindow("2026-01-01"), layers: [inst] } as unknown as AppState);
  before(store);
  const group = new LayerGroup();
  const active = createActiveSources();
  const status = vi.fn();
  const clearStatus = vi.fn();
  const stop = syncLayers(group, store, config, {
    factory: (type: string) => factories.get(type),
    app: { hosts: {}, fallback: { failures: 3, timeoutMs: 1000 } },
    status,
    clearStatus,
    active,
    snapshots: {},
    ...over,
  } as unknown as LayerContext);
  const patch = (p: Partial<AppState> | Partial<LayerInstance>, onLayer = false) =>
    store.update((s) => (onLayer ? { ...s, layers: [{ ...s.layers[0]!, ...p }] } : { ...s, ...p }));
  const fail = () => {
    const b = built.at(-1)!;
    for (let i = 0; i < 3; i++) b.ctx.health!("u", "missing");
  };
  const messages = () => status.mock.calls.map((c) => c[0]);
  return { store, group, active, status, clearStatus, patch, fail, messages, stop };
}

describe("syncLayers with fallbacks", () => {
  beforeEach(() => {
    built = [];
    vi.useFakeTimers();
  });
  afterEach(() => vi.useRealTimers());

  it("replaces the handle, keeping one layer with the same look, and says so", () => {
    const t = setup();
    t.fail();
    expect(built.map((b) => b.type)).toEqual(["arcgis-image", "xyz-time"]);
    expect(built[0]!.dispose).toHaveBeenCalledOnce();
    const [drawn, ...rest] = t.group.getLayers().getArray();
    expect(rest).toEqual([]);
    expect(drawn).toBe(built[1]!.layer);
    expect([drawn!.getOpacity(), drawn!.getVisible(), drawn!.getZIndex(), drawn!.get("uid")]).toEqual([
      0.5,
      true,
      100,
      "u",
    ]);
    built[1]!.ctx.health!("u", "ok");
    expect(t.active.get("u")).toEqual({ index: 1, status: "ok" });
    expect(t.messages()).toEqual([
      { level: "info", text: "Alpha: One could not draw this date; showing Two", uid: "u-via" },
    ]);
  });

  it("shows the no-data notice only when every service failed, drawn from the layer's own source", () => {
    const t = setup();
    t.fail();
    expect(t.messages().some((m) => m.noData)).toBe(false);
    t.fail();
    expect(built.map((b) => b.type)).toEqual(["arcgis-image", "xyz-time", "arcgis-image"]);
    expect(t.active.get("u")).toEqual({ index: 0, status: "failed" });
    expect(t.messages()).toEqual([
      expect.objectContaining({ noData: { layerId: "a", when: dayWindow("2026-01-01") }, uid: "u" }),
    ]);
    expect(t.group.getLayers().getLength()).toBe(1);
  });

  it("says that the layer could not load when no service said that there is no data", () => {
    const t = setup();
    for (let i = 0; i < 2; i++)
      for (let n = 0; n < 3; n++) built.at(-1)!.ctx.health!("u", "fail", "HTTP 500");
    expect(t.messages()).toEqual([{ level: "error", text: "Alpha: could not load (HTTP 500)", uid: "u" }]);
  });

  it("starts again on a date change and keeps position on a style change", () => {
    const t = setup();
    t.fail();
    t.patch({ palette: "x" }, true);
    expect(built).toHaveLength(2);
    expect(built[1]!.update).toHaveBeenCalledOnce();
    t.patch({ when: dayWindow("2026-01-02") });
    expect(built).toHaveLength(3);
    expect(built[2]!.type).toBe("arcgis-image");
    expect(built[2]!.update).not.toHaveBeenCalled();
    t.patch({ when: dayWindow("2026-01-03") });
    expect(built).toHaveLength(3);
    expect(built[2]!.update).toHaveBeenCalledOnce();
  });

  describe("gives a layer what it can show of the window", () => {
    const time = (window?: object) => ({ step: window ? "PT10M" : "P1D", ...(window ? { window } : {}) });
    const timed = (own: object, backup: object) =>
      ({
        ...layer,
        source: { ...layer.source, time: own },
        fallbacks: [{ ...layer.fallbacks![0]!, source: { ...layer.fallbacks![0]!.source, time: backup } }],
      }) as unknown as LayerConfig;
    const week = time({ day: { min: 1, max: 7 } });

    it("each service of its own", () => {
      const t = setup(timed(time(), week));
      t.patch({ when: dayWindow("2026-01-10", 31) });
      expect(built[0]!.update.mock.lastCall![1]).toEqual(dayWindow("2026-01-10"));
      t.fail();
      expect(built[1]!.when).toEqual(dayWindow("2026-01-10", 7));
      t.fail();
      expect(t.messages().at(-1)).toMatchObject({ noData: { when: dayWindow("2026-01-10") } });
    });

    it("and leaves it alone while nothing changes that it shows", () => {
      const t = setup(timed(time(), time()));
      t.fail();
      built[1]!.ctx.health!("u", "ok");
      t.patch({ when: minuteWindow("2026-01-01T18:00Z") });
      t.patch({ when: dayWindow("2026-01-01", 7) });
      expect(built).toHaveLength(2);
      expect(t.active.get("u")).toEqual({ index: 1, status: "ok" });
      t.patch({ when: dayWindow("2026-01-02", 7) });
      expect(built).toHaveLength(3); // another day: its own source first
    });

    it("but asks its own source again when only that one shows the change", () => {
      const t = setup(timed(week, time()));
      t.fail();
      expect(built[1]!.when).toEqual(dayWindow("2026-01-01"));
      t.patch({ when: dayWindow("2026-01-01", 7) });
      expect(built[2]).toMatchObject({ type: "arcgis-image", when: dayWindow("2026-01-01", 7) });
    });

    it("and of its own window when it is pinned", () => {
      const pin = dayWindow("2025-06-01", 3);
      const t = setup(timed(week, week));
      t.patch({ when: pin }, true);
      expect(built[0]!.update.mock.lastCall![1]).toEqual(pin);
      t.patch({ when: dayWindow("2026-01-05") });
      expect(built[0]!.update).toHaveBeenCalledTimes(1);
    });

    it("and keeps today as it was drawn when only the look changes", () => {
      vi.setSystemTime("2026-01-05T12:03:00Z");
      const t = setup(timed(time({ minute: { min: 10, max: 1440 } }), week));
      t.patch({ when: dayWindow("2026-01-05") });
      const drawn = built[0]!.update.mock.lastCall![1];
      expect(drawn).toEqual(minuteWindow("2026-01-05T12:00Z", 1440));
      vi.setSystemTime("2026-01-05T13:03:00Z");
      t.patch({ opacity: 0.3 }, true);
      expect(built[0]!.update.mock.lastCall![1]).toBe(drawn);
    });
  });

  describe("keeps the window it drew, however far the clock moves", () => {
    const hours = (max: number) => ({ step: "PT10M", window: { minute: { min: 10, max } } });
    const timed = (own: object, backup: object, over: object = {}) =>
      ({
        ...layer,
        source: { ...layer.source, time: own },
        fallbacks: [
          { ...layer.fallbacks![0]!, source: { ...layer.fallbacks![0]!.source, time: backup }, ...over },
        ],
      }) as unknown as LayerConfig;
    const today = { when: dayWindow("2026-01-05") };
    const shown = (t: ReturnType<typeof setup>) =>
      t.active.shown(layer, t.store.get().layers[0]!, t.store.get());
    beforeEach(() => vi.setSystemTime("2026-01-05T12:03:00Z"));

    it.each([
      ["over a step", "2026-01-05T12:13:00Z"],
      ["over midnight UTC", "2026-01-06T00:10:00Z"],
      ["over days", "2026-01-08T12:00:00Z"],
    ])("for the next service and for what it says is missing: %s", (_what, later) => {
      const cfg = timed(hours(1440), hours(720));
      const lacks = vi.fn((_c: LayerConfig, _i: number, _w: When, _at: Date) => false);
      const t = setup(cfg, { lacks });
      t.patch(today);
      expect(shown(t)).toEqual(minuteWindow("2026-01-05T12:00Z", 1440));
      vi.setSystemTime(later);
      t.fail();
      expect(built[1]!.when).toEqual(minuteWindow("2026-01-05T12:00Z", 720));
      expect(shown(t)).toBe(built[1]!.when);
      expect(lacks.mock.lastCall!.slice(1)).toEqual([1, today.when, new Date("2026-01-05T12:03:00Z")]);
      t.fail();
      expect(t.messages().at(-1).noData.when).toEqual(minuteWindow("2026-01-05T12:00Z", 1440));
      expect(shown(t)).toEqual(minuteWindow("2026-01-05T12:00Z", 1440));
    });

    it("until something else is asked: then the map draws the newest, and all hear of it", () => {
      const t = setup(timed(hours(1440), hours(720)));
      t.patch(today);
      vi.setSystemTime("2026-01-05T12:13:00Z");
      const heard = vi.fn(() => [t.active.get("u").status, shown(t)]);
      t.active.subscribe(heard);
      t.patch({ when: dayWindow("2026-01-05", 3) });
      const next = minuteWindow("2026-01-05T12:10Z", 1440);
      expect(built[0]!.update.mock.lastCall![1]).toEqual(next);
      expect(heard).toHaveLastReturnedWith(["trying", next]);
      expect(t.active.clock("u")).toEqual(new Date("2026-01-05T12:13:00Z"));
    });

    it("and asks the other services for what is asked now, also when its own shows no change", () => {
      const week = { step: "P1D", window: { day: { min: 1, max: 7 } } };
      const t = setup(timed({ step: "P1D" }, week, { end: "2026-01-03" }));
      t.patch(today);
      t.patch({ when: dayWindow("2026-01-05", 7) });
      expect(built[0]!.update.mock.lastCall![1]).toEqual(dayWindow("2026-01-05"));
      t.fail(); // for one day this backup has nothing, for the week it has four
      expect(built[1]).toMatchObject({ type: "xyz-time", when: dayWindow("2026-01-05", 7) });
    });

    it("draws once for a change that another listener adds to", () => {
      const t = setup(timed(hours(1440), hours(720)), {}, (store) =>
        store.subscribe((next, prev) => {
          if (next.layers !== prev.layers) store.update((s) => ({ ...s, ...today }));
        }),
      );
      const times = built[0]!.update.mock.calls.length;
      t.patch({ palette: "x" }, true);
      expect(built[0]!.update.mock.calls.slice(times).map((c) => c[1])).toEqual([
        minuteWindow("2026-01-05T12:00Z", 1440),
      ]);
    });
  });

  it("ignores a disposed handle and disposes everything when the layer goes", () => {
    const t = setup();
    t.fail();
    built[0]!.ctx.status({ level: "error", text: "late", uid: "u" });
    built[0]!.ctx.health!("u", "ok");
    expect(t.messages()).toEqual([]);
    expect(t.active.get("u")).toEqual({ index: 1, status: "trying" });
    t.patch({ layers: [] });
    expect(built[1]!.dispose).toHaveBeenCalledOnce();
    expect(t.group.getLayers().getLength()).toBe(0);
    expect(t.active.get("u").index).toBe(0);
  });

  it("times out a silent service, but not while the layer is hidden", () => {
    const t = setup();
    t.patch({ visible: false }, true);
    built[0]!.ctx.status({ level: "busy", text: "Loading", uid: "u" });
    vi.advanceTimersByTime(5000);
    expect(built).toHaveLength(1);
    t.patch({ visible: true }, true);
    vi.advanceTimersByTime(1000);
    expect(built).toHaveLength(2);
  });

  it("says which type nobody draws, and draws the other layers", () => {
    const t = setup();
    t.patch({ layers: [{ ...inst, uid: "odd", id: "odd" }, inst] });
    expect(t.group.getLayers().getLength()).toBe(1);
    expect(t.messages()).toEqual([
      { level: "error", text: expect.stringContaining('no renderer for "unheard-of"'), uid: "odd" },
    ]);
  });

  it("takes back what it said of a layer when that is over, or the layer goes", () => {
    const status = createStatusBus();
    const said = () => status.list().map(({ text }) => text);
    const t = setup(layer, { status: status.push, clearStatus: status.clearFor });
    const odd = { ...inst, uid: "odd", id: "odd" };
    t.patch({ layers: [odd, inst] });
    expect(said()).toEqual([expect.stringContaining("no renderer")]);
    t.patch({ layers: [inst] });
    expect(said(), "nobody could draw it, and it is gone").toEqual([]);
    built[0]!.update.mockImplementationOnce(() => {
      throw new Error("boom");
    });
    t.patch({ opacity: 0.1 }, true);
    expect(said()).toEqual(["Alpha: boom"]);
    t.patch({ opacity: 0.2 }, true);
    expect(said(), "it could follow the next change").toEqual([]);
    const action = { label: "Add key", run() {} };
    built[0]!.ctx.status({ level: "info", text: "Needs a key", uid: "u", action });
    expect(said()).toEqual(["Needs a key"]);
    t.patch({ layers: [] });
    expect(said(), "what a layer with other services asked for").toEqual([]);
  });

  it("stops for good: disposes what it drew, and hears neither the store nor the clock", () => {
    const t = setup();
    t.stop();
    expect(built[0]!.dispose).toHaveBeenCalledOnce();
    expect(t.group.getLayers().getLength()).toBe(0);
    t.patch({ when: dayWindow("2026-01-02") });
    vi.advanceTimersByTime(5000);
    expect(built).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(0);
  });
});
