import { describe, expect, it, vi } from "vitest";
import { createStore } from "../core/store";
import { addLayer } from "../core/actions";
import type { AppState, Config, LayerConfig } from "../core/types";
import {
  applyLatestDate,
  createLatestDates,
  formatDay,
  formatLatest,
  loadLatestDates,
  noLatestDates,
  watchCoverageNotices,
  watchSubDailyTime,
} from "./latestDates";
import { createActiveSources } from "./activeSources";
import { createCoverage, type CoverageSnapshot } from "./coverage";

const latest = createLatestDates({
  generated: "x",
  layers: {
    lag: { latest: "2026-12-10" },
    fresh: { latest: "2026-12-13" },
    hourly: { latest: "2026-12-11", latestTime: "23:50" },
  },
});
const base: AppState = {
  view: { center: [0, 0], zoom: 2 },
  date: "2026-12-12",
  time: null,
  dateEnd: null,
  basemap: "b",
  layers: [],
  selected: null,
};
const withLayer = (id: string, s = base) => addLayer(s, () => ({ id }) as LayerConfig, id);
const TILES =
  "https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/SST/default/{YYYY}/GoogleMapsCompatible_Level7/{z}.png";
const LAG = {
  id: "lag",
  title: "Lagging layer",
  source: { type: "arcgis-image", url: "https://h/lag/exportImage" },
};
const config = { layers: new Map([["lag", LAG]]) } as unknown as Config;

describe("latest dates service", () => {
  it("looks up entries and ignores missing ones", () => {
    expect(latest.latestFor("lag")?.latest).toBe("2026-12-10");
    expect(latest.latestFor("nope")).toBeUndefined();
    expect(latest.latestFor("toString")).toBeUndefined();
    expect(createLatestDates(null).latestFor("lag")).toBeUndefined();
  });
  it("carries start and startTime, and tolerates entries without them", () => {
    const l = createLatestDates({
      generated: "x",
      layers: {
        old: { latest: "2026-12-10", start: "2012-01-02" },
        hourly: { latest: "2026-12-11", latestTime: "23:50", start: "2018-05-01", startTime: "00:10" },
        legacy: { latest: "2026-12-10" },
        bad: { latest: "2026-12-10", start: "soon", startTime: "00:10" } as never,
        badTime: { latest: "2026-12-10", start: "2012-01-02", startTime: "midnight" } as never,
      },
    });
    expect(l.latestFor("old")).toEqual({ latest: "2026-12-10", start: "2012-01-02" });
    expect(l.latestFor("hourly")).toEqual({
      latest: "2026-12-11",
      latestTime: "23:50",
      start: "2018-05-01",
      startTime: "00:10",
    });
    expect(l.latestFor("legacy")).toEqual({ latest: "2026-12-10" });
    expect(l.latestFor("bad")).toEqual({ latest: "2026-12-10" });
    expect(l.latestFor("badTime")).toEqual({ latest: "2026-12-10", start: "2012-01-02" });
  });
  it("loads once through the client and survives failures", async () => {
    const client = {
      latest: vi.fn(async () => ({ generated: "x", layers: { a: { latest: "2026-01-02" } } })),
    };
    expect((await loadLatestDates(client)).latestFor("a")?.latest).toBe("2026-01-02");
    expect((await loadLatestDates({ latest: async () => null })).latestFor("a")).toBeUndefined();
    expect(
      (await loadLatestDates({ latest: async () => Promise.reject(new Error("x")) })).latestFor("a"),
    ).toBeUndefined();
  });
  it("formats dates", () => {
    expect(formatDay("2026-12-11")).toBe("11 Dec 2026");
    expect(formatLatest({ latest: "2026-12-11", latestTime: "23:50" })).toBe("11 Dec 2026 23:50 UTC");
  });
});

describe("applyLatestDate (initial date)", () => {
  it("starts at the first layer's latest date when it lags the default", () => {
    expect(applyLatestDate(withLayer("lag"), latest, false).date).toBe("2026-12-10");
  });
  it("uses latestTime for sub-daily layers", () => {
    const s = applyLatestDate(withLayer("hourly"), latest, false);
    expect([s.date, s.time]).toEqual(["2026-12-11", "23:50"]);
  });
  it("keeps the default when the layer is current, has no entry, or there is no snapshot", () => {
    expect(applyLatestDate(withLayer("fresh"), latest, false).date).toBe("2026-12-12");
    expect(applyLatestDate(withLayer("other"), latest, false).date).toBe("2026-12-12");
    expect(applyLatestDate(withLayer("lag"), noLatestDates, false).date).toBe("2026-12-12");
    expect(applyLatestDate(base, latest, false)).toBe(base);
  });
  it("never overrides a date from the URL", () => {
    expect(applyLatestDate(withLayer("lag"), latest, true).date).toBe("2026-12-12");
  });
});

describe("watchCoverageNotices", () => {
  const setup = (snap: CoverageSnapshot | null = null) => {
    const store = createStore(base);
    const active = createActiveSources();
    const push = vi.fn();
    const clearFor = vi.fn();
    watchCoverageNotices(store, config, createCoverage(latest, snap), { push, clearFor }, active);
    return { store, push, clearFor, active };
  };
  it("raises a structured no-data notice for a lagging layer and never moves the date", () => {
    const { store, push } = setup();
    store.update((s) => withLayer("lag", s));
    expect(push).toHaveBeenCalledTimes(1);
    const msg = push.mock.calls[0]![0];
    const uid = store.get().layers[0]!.uid;
    expect(msg.text).toBe("Lagging layer has no data for 12 Dec 2026.");
    expect(msg.noData).toEqual({ layerId: "lag", layerUid: uid, date: "2026-12-12", time: null });
    expect(store.get().date).toBe("2026-12-12");
  });
  it("follows the selected date while it stays past the latest", () => {
    const { store, push } = setup();
    store.update((s) => withLayer("lag", s));
    store.update((s) => ({ ...s, date: "2026-12-11" }));
    expect(push).toHaveBeenCalledTimes(2);
    expect(push.mock.calls[1]![0].noData.date).toBe("2026-12-11");
  });
  it("stays quiet for current layers, unknown layers and dates at or before latest", () => {
    const { store, push } = setup();
    store.update((s) => withLayer("fresh", s));
    store.update((s) => withLayer("other", s));
    expect(push).not.toHaveBeenCalled();
  });
  it("stays quiet while a backup has the day, and speaks up past the backup's newest", () => {
    const backed = {
      ...LAG,
      fallbacks: [{ source: { type: "gibs-wmts", url: TILES }, start: "2002-06-01" }],
    };
    config.layers.set("lag", backed as unknown as LayerConfig);
    try {
      const sources = { "gibs/SST": { start: "2002-06-01", end: "2026-12-12" } };
      const { store, push } = setup({ generated: "x", down: {}, sources });
      store.update((s) => withLayer("lag", s));
      expect(push).not.toHaveBeenCalled();
      store.update((s) => withLayer("lag", { ...s, layers: [], date: "2026-12-13" }));
      expect(push).toHaveBeenCalledTimes(1);
    } finally {
      config.layers.set("lag", LAG as unknown as LayerConfig);
    }
  });
  it("clears when a service draws the day after all", () => {
    const { store, active, clearFor } = setup();
    store.update((s) => withLayer("lag", s));
    const uid = store.get().layers[0]!.uid;
    active.set(uid, { index: 1, status: "trying" });
    expect(clearFor).not.toHaveBeenCalled();
    active.set(uid, { index: 1, status: "ok" });
    expect(clearFor).toHaveBeenCalledWith(`latest:${uid}`);
  });
  it("clears when the date moves back or the layer is removed", () => {
    const { store, clearFor } = setup();
    store.update((s) => withLayer("lag", s));
    store.update((s) => ({ ...s, date: "2026-12-09" }));
    expect(clearFor).toHaveBeenCalledTimes(1);
  });
});

describe("sub-daily defaults", () => {
  const now = new Date("2026-12-14T23:48:00Z");
  const sub = (step: string, lagMinutes: number) => ({
    id: "x",
    title: "x",
    source: { type: "xyz-time", time: { code: "t", step, lagMinutes } },
  });
  const cfg = {
    layers: new Map<string, unknown>([
      ["goes", { ...sub("PT10M", 60), id: "goes" }],
      ["ahi", { ...sub("PT1H", 180), id: "ahi" }],
      ["sst", { id: "sst", title: "sst", source: { type: "gibs-wmts", time: { step: "P1D" } } }],
    ]),
  } as unknown as Config;
  const snap = createLatestDates({
    generated: "x",
    layers: {
      ahi: { latest: "2026-12-14", latestTime: "21:00" },
      goes: { latest: "2026-12-14", latestTime: "23:20" },
      stale: { latest: "2026-12-13", latestTime: "23:50" },
    },
  });
  const state = (...ids: string[]) =>
    ids.reduce((s, id) => withLayer(id, s), { ...base, date: "2026-12-13" });

  it("a fresh load starts at the layer's latest slot from latest.json, even when the default date is older", () => {
    const s = applyLatestDate(state("goes"), snap, false, cfg, now);
    expect([s.date, s.time]).toEqual(["2026-12-14", "23:20"]);
  });
  it("snaps the snapshot's time to the layer's slots", () => {
    const odd = createLatestDates({
      generated: "x",
      layers: { ahi: { latest: "2026-12-14", latestTime: "21:40" } },
    });
    const s = applyLatestDate(state("ahi"), odd, false, cfg, now);
    expect([s.date, s.time]).toEqual(["2026-12-14", "21:00"]);
  });
  it("falls back to now minus the lag when there is no snapshot entry (GOES does not default to 00:00)", () => {
    const s = applyLatestDate(state("goes"), noLatestDates, false, cfg, now);
    expect([s.date, s.time]).toEqual(["2026-12-14", "22:40"]);
    const h = applyLatestDate(state("ahi"), noLatestDates, false, cfg, now);
    expect([h.date, h.time]).toEqual(["2026-12-14", "20:00"]);
  });
  it("never starts in the future, even when the snapshot is ahead of the clock", () => {
    const ahead = createLatestDates({
      generated: "x",
      layers: { goes: { latest: "2026-12-14", latestTime: "23:59" } },
    });
    const s = applyLatestDate(state("goes"), ahead, false, cfg, new Date("2026-12-14T12:00:00Z"));
    expect([s.date, s.time]).toEqual(["2026-12-14", "12:00"]);
  });
  it("a daily first layer keeps the default date; a sub-daily second layer gets a time only on today", () => {
    expect(applyLatestDate(state("sst", "goes"), snap, false, cfg, now).time).toBeNull();
    const today = { ...state("sst", "goes"), date: "2026-12-14" };
    expect(applyLatestDate(today, snap, false, cfg, now).time).toBe("23:20");
  });
  it("a URL date of today without a time still starts at the newest slot; an older URL date keeps 00:00", () => {
    const today = { ...state("goes"), date: "2026-12-14" };
    expect(applyLatestDate(today, snap, true, cfg, now).time).toBe("23:20");
    expect(applyLatestDate(state("goes"), snap, true, cfg, now).time).toBeNull();
  });
  it("never overrides a time from the URL", () => {
    const s = { ...state("goes"), date: "2026-12-14", time: "10:00" };
    expect(applyLatestDate(s, snap, true, cfg, now).time).toBe("10:00");
  });
  it("turning on a sub-daily layer on today sets its newest time; a set time is kept", () => {
    vi.useFakeTimers({ now });
    const store = createStore({ ...base, date: "2026-12-14" });
    watchSubDailyTime(store, cfg, noLatestDates);
    store.update((s) => withLayer("sst", s));
    expect(store.get().time).toBeNull();
    store.update((s) => withLayer("goes", s));
    expect(store.get().time).toBe("22:40");
    store.update((s) => ({ ...s, time: "03:00" }));
    store.update((s) => withLayer("ahi", s));
    expect(store.get().time).toBe("03:00");
    vi.useRealTimers();
  });
});
