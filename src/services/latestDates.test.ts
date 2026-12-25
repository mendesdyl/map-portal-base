import { describe, expect, it, vi } from "vitest";
import { createStore } from "../core/store";
import { addLayer } from "../core/actions";
import type { AppState, Config, LayerConfig } from "../core/types";
import { dayWindow, minuteWindow } from "../time/window";
import {
  applyLatestDate,
  createLatestDates,
  formatDay,
  formatLatest,
  loadLatestDates,
  newestWindow,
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
    hours: { latest: "2026-12-10" },
    fresh: { latest: "2026-12-13" },
    hourly: { latest: "2026-12-11", latestTime: "23:50" },
  },
});
const base: AppState = {
  view: { center: [0, 0], zoom: 2 },
  when: dayWindow("2026-12-12"),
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
const HOURLY = { id: "hourly", title: "Hourly layer", source: { type: "xyz-time", time: { step: "PT10M" } } };
const HOURS = {
  id: "hours",
  title: "The last hours",
  source: { type: "xyz-time", time: { step: "PT10M", window: { minute: { min: 60, max: 1440 } } } },
};
const config = {
  layers: new Map<string, unknown>([
    ["lag", LAG],
    ["hours", HOURS],
    ["hourly", HOURLY],
  ]),
} as unknown as Config;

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

describe("applyLatestDate (initial window)", () => {
  const start = (id: string, dates = latest, urlHasDate = false) =>
    applyLatestDate(withLayer(id), dates, urlHasDate, config).when;
  it("starts at the first layer's latest date when it lags the default", () => {
    expect(start("lag")).toEqual(dayWindow("2026-12-10"));
  });
  it("uses latestTime for sub-daily layers", () => {
    expect(start("hourly")).toEqual(minuteWindow("2026-12-11T23:50Z"));
  });
  it("keeps the default when the layer is current, has no entry, or there is no snapshot", () => {
    expect(start("fresh")).toEqual(base.when);
    expect(start("other")).toEqual(base.when);
    expect(start("lag", noLatestDates)).toEqual(base.when);
    expect(applyLatestDate(base, latest, false, config)).toBe(base);
  });
  it("never overrides a date from the URL", () => {
    expect(start("lag", latest, true)).toEqual(base.when);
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
    expect(msg.noData).toEqual({ layerId: "lag", layerUid: uid, when: base.when });
    expect(store.get().when).toBe(base.when);
  });
  it("follows the selected date while it stays past the latest", () => {
    const { store, push } = setup();
    store.update((s) => withLayer("lag", s));
    store.update((s) => ({ ...s, when: dayWindow("2026-12-11") }));
    expect(push).toHaveBeenCalledTimes(2);
    expect(push.mock.calls[1]![0].noData.when).toEqual(dayWindow("2026-12-11"));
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
      store.update((s) => withLayer("lag", { ...s, layers: [], when: dayWindow("2026-12-13") }));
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
  it("says it once for a change that the layer does not show", () => {
    const { store, push } = setup();
    store.update((s) => withLayer("lag", s));
    store.update((s) => ({ ...s, when: minuteWindow("2026-12-12T18:00Z", 1440) }));
    store.update((s) => ({ ...s, when: dayWindow("2026-12-12", 7) }));
    expect(push).toHaveBeenCalledTimes(1);
  });
  it("speaks of the window that the map drew, however far the clock moves", () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-14T12:34:00Z") });
    try {
      const { store, push, active } = setup();
      const next = withLayer("hours", { ...base, when: dayWindow("2026-12-14") });
      const drawn = minuteWindow("2026-12-14T12:30Z", 1440);
      active.drew(next.layers[0]!.uid, { when: drawn, at: new Date() });
      vi.setSystemTime(new Date("2026-12-16T12:00:00Z"));
      store.update(() => next);
      store.update((s) => ({ ...s, layers: s.layers.map((l) => ({ ...l, opacity: 0.5 })) }));
      expect(push).toHaveBeenCalledTimes(1);
      expect(push.mock.calls[0]![0].noData.when).toEqual(drawn);
    } finally {
      vi.useRealTimers();
    }
  });
  it("clears when the date moves back or the layer is removed", () => {
    const { store, clearFor } = setup();
    store.update((s) => withLayer("lag", s));
    store.update((s) => ({ ...s, when: dayWindow("2026-12-09") }));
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
  const [minute, day] = [
    { min: 10, max: 1440 },
    { min: 1, max: 31 },
  ];
  const cfg = {
    layers: new Map<string, unknown>([
      ["goes", { ...sub("PT10M", 60), id: "goes" }],
      ["ahi", { ...sub("PT1H", 180), id: "ahi" }],
      ["sst", { id: "sst", title: "sst", source: { type: "gibs-wmts", time: { step: "P1D" } } }],
      ["hours", { id: "hours", source: { type: "x", time: { step: "PT10M", window: { minute } } } }],
      ["both", { id: "both", source: { type: "x", time: { step: "PT10M", window: { minute, day } } } }],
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
    ids.reduce<AppState>((s, id) => withLayer(id, s), { ...base, when: dayWindow("2026-12-13") });
  const today = (s: AppState): AppState => ({ ...s, when: dayWindow("2026-12-14") });
  const start = (s: AppState, dates = snap, urlHasDate = false, at = now) =>
    applyLatestDate(s, dates, urlHasDate, cfg, at).when;

  it("a fresh load starts at the layer's latest slot from latest.json, even when the default date is older", () => {
    expect(start(state("goes"))).toEqual(minuteWindow("2026-12-14T23:20Z"));
  });
  it("snaps the snapshot's time to the layer's slots", () => {
    const odd = createLatestDates({
      generated: "x",
      layers: { ahi: { latest: "2026-12-14", latestTime: "21:40" } },
    });
    expect(start(state("ahi"), odd)).toEqual(minuteWindow("2026-12-14T21:00Z"));
  });
  it("falls back to now minus the lag when there is no snapshot entry (GOES does not default to 00:00)", () => {
    expect(start(state("goes"), noLatestDates)).toEqual(minuteWindow("2026-12-14T22:40Z"));
    expect(start(state("ahi"), noLatestDates)).toEqual(minuteWindow("2026-12-14T20:00Z"));
  });
  it("never starts in the future, even when the snapshot is ahead of the clock", () => {
    const ahead = createLatestDates({
      generated: "x",
      layers: { goes: { latest: "2026-12-14", latestTime: "23:59" } },
    });
    const noon = new Date("2026-12-14T12:00:00Z");
    expect(start(state("goes"), ahead, false, noon)).toEqual(minuteWindow("2026-12-14T12:00Z"));
  });
  it("a daily first layer keeps the default date; a sub-daily second layer gets a time only on today", () => {
    expect(start(state("sst", "goes"))).toEqual(dayWindow("2026-12-13"));
    expect(start(today(state("sst", "goes")))).toEqual(minuteWindow("2026-12-14T23:20Z"));
  });
  it("a URL date of today without a time still starts at the newest slot; an older URL date keeps 00:00", () => {
    expect(start(today(state("goes")), snap, true)).toEqual(minuteWindow("2026-12-14T23:20Z"));
    expect(start(state("goes"), snap, true)).toEqual(dayWindow("2026-12-13"));
  });
  it("never overrides a time or several days from the URL", () => {
    for (const when of [minuteWindow("2026-12-14T10:00Z"), dayWindow("2026-12-14", 7)])
      expect(start({ ...state("goes"), when }, snap, true)).toBe(when);
  });
  it("turning on a sub-daily layer on today sets its newest time; a set time is kept", () => {
    vi.useFakeTimers({ now });
    const store = createStore(today(base));
    watchSubDailyTime(store, cfg, noLatestDates);
    store.update((s) => withLayer("sst", s));
    expect(store.get().when).toEqual(dayWindow("2026-12-14"));
    store.update((s) => withLayer("goes", s));
    expect(store.get().when).toEqual(minuteWindow("2026-12-14T22:40Z"));
    store.update((s) => ({ ...s, when: minuteWindow("2026-12-14T03:00Z") }));
    store.update((s) => withLayer("ahi", s));
    expect(store.get().when).toEqual(minuteWindow("2026-12-14T03:00Z"));
    vi.useRealTimers();
  });
  it("turning one on beside a window of several days leaves the days alone", () => {
    vi.useFakeTimers({ now });
    const store = createStore<AppState>({ ...base, when: dayWindow("2026-12-14", 7) });
    watchSubDailyTime(store, cfg, noLatestDates);
    store.update((s) => withLayer("goes", s));
    expect(store.get().when).toEqual(dayWindow("2026-12-14", 7));
    vi.useRealTimers();
  });

  describe("for layers that take a window", () => {
    it("the last 24 hours end now, not at a slot, when the layer only takes minutes", () => {
      expect(start(state("hours"))).toEqual(minuteWindow("2026-12-14T23:48Z", 1440));
    });
    it("a day stays a day when the layer can show it", () => {
      expect(start(today(state("both")))).toEqual(dayWindow("2026-12-14"));
    });
    it("Today moves the end and keeps the length, in days or up to now", () => {
      const go = (s: AppState) => newestWindow(s, cfg, snap, now);
      expect(go({ ...state("both"), when: dayWindow("2026-12-01", 7) })).toEqual(dayWindow("2026-12-14", 7));
      expect(go({ ...state("both"), when: minuteWindow("2026-12-01T10:00Z", 180) })).toEqual(
        minuteWindow("2026-12-14T23:48Z", 180),
      );
      expect(go({ ...state("both", "goes"), when: minuteWindow("2026-12-01T10:00Z", 180) })).toEqual(
        minuteWindow("2026-12-14T23:20Z", 180),
      );
      expect(go(state("sst"))).toEqual(dayWindow("2026-12-14"));
    });
    it("Today gives the newest time beside a range too, where the date bar shows a time", () => {
      const go = (...ids: string[]) => newestWindow({ ...state(...ids), when: week }, cfg, snap, now);
      const week = dayWindow("2026-12-01", 7);
      expect(go("goes")).toEqual(minuteWindow("2026-12-14T23:20Z"));
      expect(go("sst", "goes")).toEqual(minuteWindow("2026-12-14T23:20Z"));
      expect(go("both", "goes")).toEqual(minuteWindow("2026-12-14T23:20Z", 1440));
      for (const id of ["sst", "both", "hours"]) expect(go(id)).toEqual(dayWindow("2026-12-14", 7));
    });
  });
});

describe("west of Greenwich, once the UTC day is a day later than the user's", () => {
  it("today still opens at the newest slot, though that has the date of tomorrow", () => {
    const tz = process.env.TZ;
    try {
      process.env.TZ = "America/Los_Angeles";
      const evening = new Date("2026-12-15T01:00:00Z"); // 17:00 on the 14th
      const cfg = { layers: new Map([["hourly", HOURLY]]) } as unknown as Config;
      const s = { ...withLayer("hourly"), when: dayWindow("2026-12-14") };
      expect(applyLatestDate(s, noLatestDates, true, cfg, evening).when).toEqual(
        minuteWindow("2026-12-15T01:00Z"),
      );
    } finally {
      if (tz === undefined) delete process.env.TZ;
      else process.env.TZ = tz;
    }
  });
});
