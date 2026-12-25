import LayerGroup from "ol/layer/Group";
import VectorLayer from "ol/layer/Vector";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createStore } from "../core/store";
import type { AppState, Config, LayerConfig, LayerInstance, When } from "../core/types";
import { dayWindow, minuteWindow } from "../time/window";
import { createActiveSources } from "../services/activeSources";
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

function setup(cfg = layer) {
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
  } as unknown as LayerContext);
  const patch = (p: Partial<AppState> | Partial<LayerInstance>, onLayer = false) =>
    store.update((s) => (onLayer ? { ...s, layers: [{ ...s.layers[0]!, ...p }] } : { ...s, ...p }));
  const fail = () => {
    const b = built.at(-1)!;
    for (let i = 0; i < 3; i++) b.ctx.health!("u", "fail");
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
