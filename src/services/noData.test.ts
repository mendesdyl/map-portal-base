import { describe, expect, it } from "vitest";
import { addLayer } from "../core/actions";
import type { AppState, Config, LayerConfig, When } from "../core/types";
import { dayWindow, minuteWindow } from "../time/window";
import { createCoverage } from "./coverage";
import { createLatestDates } from "./latestDates";
import { anchorOffset, jumpName, jumpFrom, noDataNotices } from "./noData";
import type { StatusEntry } from "./status";

const latest = createLatestDates({
  generated: "x",
  layers: { lag: { latest: "2026-12-10" }, hourly: { latest: "2026-12-11", latestTime: "23:50" } },
});
const coverage = createCoverage(latest, null);
/** The map drew nothing here, so the clock is only for a window that depends on it. */
const AT = new Date("2026-12-14T12:00:00Z");
const active = { clock: () => AT };
const source = { type: "arcgis-image", url: "https://h/x/exportImage", params: {} } as LayerConfig["source"];
const layers = new Map<string, Partial<LayerConfig>>([
  ["lag", { source, id: "lag", title: "Lagging layer" }],
  [
    "hourly",
    {
      source: { ...source, time: { step: "PT10M" } } as LayerConfig["source"],
      id: "hourly",
      title: "Hourly layer",
    },
  ],
  ["old", { source, id: "old", title: "Old layer (2002-2016)", status: "ended" }],
  ["live", { source, id: "live", title: "Live layer" }],
]);
const config = { layers } as unknown as Config;
const base: AppState = {
  view: { center: [0, 0], zoom: 2 },
  when: dayWindow("2026-12-12"),
  basemap: "b",
  layers: [],
  selected: null,
};
const withLayers = (...ids: string[]) =>
  ids.reduce((s, id) => addLayer(s, () => ({ id }) as LayerConfig, id), base);
let n = 0;
const entry = (over: Partial<StatusEntry>): StatusEntry => ({
  id: ++n,
  at: 0,
  level: "error",
  text: "x",
  ...over,
});

describe("jumpFrom", () => {
  const cfg = (id: string) => layers.get(id) as LayerConfig;
  it("offers the snapshot's latest, with its time", () => {
    expect(jumpFrom(cfg("hourly"), coverage, latest, dayWindow("2026-12-12"), AT)).toEqual({
      end: "2026-12-11T23:50Z",
      label: "11 Dec 2026 23:50 UTC",
    });
  });
  it("falls back to the configured end of an ended layer", () => {
    expect(jumpFrom(cfg("old"), coverage, latest, dayWindow("2026-12-12"), AT)).toBeNull(); // a year alone is not a day
    const old = { ...cfg("old"), title: "Old", statusNote: "last file 2016-12-31" };
    expect(jumpFrom(old, coverage, latest, dayWindow("2026-12-12"), AT)).toEqual({
      end: "2016-12-31",
      label: "31 Dec 2016",
    });
  });
  it("is null for a live layer with no snapshot entry", () => {
    expect(jumpFrom(cfg("live"), coverage, latest, dayWindow("2026-12-12"), AT)).toBeNull();
  });
});

describe("noDataNotices", () => {
  it("makes one notice per layer instance with a jump to the last day", () => {
    const s = withLayers("lag");
    const uid = s.layers[0]!.uid;
    const out = noDataNotices(
      [
        entry({ uid, noData: { layerId: "lag", when: dayWindow("2026-12-12") } }),
        entry({ uid, level: "busy" }),
      ],
      s,
      config,
      latest,
      coverage,
      active,
    );
    expect(out).toHaveLength(1);
    expect(out[0]!.text).toBe("Lagging layer has no data for 12 Dec 2026.");
    expect(out[0]!.jump).toMatchObject({ end: "2026-12-10", label: "10 Dec 2026" });
    expect(jumpName(out[0]!)).toBe("Jump to 10 Dec 2026, the last day with data for Lagging layer");
  });
  it("asks for each layer with the clock that the map drew it with", () => {
    const s = withLayers("lag", "hourly");
    const [lag, hourly] = s.layers.map((l) => l.uid);
    const drawnAt = new Map([
      [lag, new Date("2026-12-14T02:00:00Z")],
      [hourly, new Date("2026-12-14T09:00:00Z")],
    ]);
    const asked = new Map<string, Set<Date>>();
    const of: typeof coverage.of = (cfg, when, at) => {
      asked.set(cfg.id, (asked.get(cfg.id) ?? new Set()).add(at));
      return coverage.of(cfg, when, at);
    };
    noDataNotices(
      s.layers.map(({ id, uid }) => entry({ uid, noData: { layerId: id, when: base.when } })),
      s,
      config,
      latest,
      { ...coverage, of },
      { clock: (uid) => drawnAt.get(uid) ?? new Date(0) },
    );
    expect(asked).toEqual(
      new Map([
        ["lag", new Set([drawnAt.get(lag)])],
        ["hourly", new Set([drawnAt.get(hourly)])],
      ]),
    );
  });
  it("de-duplicates a tile-failure message and a latest-date message for the same layer", () => {
    const s = withLayers("lag");
    const uid = s.layers[0]!.uid;
    const out = noDataNotices(
      [
        entry({ uid, noData: { layerId: "lag", when: dayWindow("2026-12-12") } }),
        entry({
          uid: `latest:${uid}`,
          noData: { layerId: "lag", layerUid: uid, when: dayWindow("2026-12-12") },
        }),
      ],
      s,
      config,
      latest,
      coverage,
      active,
    );
    expect(out).toHaveLength(1);
    expect(out[0]!.key).toBe(uid);
  });
  it("shows no button without a known last day, on the last day itself, or for a pinned layer", () => {
    const s = withLayers("live", "lag");
    const [live, lag] = s.layers;
    const pinned: AppState = { ...s, layers: [live!, { ...lag!, when: dayWindow("2026-12-01") }] };
    const out = noDataNotices(
      [
        entry({ uid: live!.uid, noData: { layerId: "live", when: dayWindow("2026-12-12") } }),
        entry({ uid: lag!.uid, noData: { layerId: "lag", when: dayWindow("2026-12-10") } }),
      ],
      pinned,
      config,
      latest,
      coverage,
      active,
    );
    expect(out.map((o) => o.jump)).toEqual([null, null]);
  });
  it("drops messages for removed layers and ignores messages without noData", () => {
    const s = withLayers("lag");
    const out = noDataNotices(
      [
        entry({ uid: "gone", noData: { layerId: "lag", when: dayWindow("2026-12-12") } }),
        entry({ uid: s.layers[0]!.uid }),
      ],
      s,
      config,
      latest,
      coverage,
      active,
    );
    expect(out).toEqual([]);
  });
  it("names the time for a sub-daily layer", () => {
    const s = withLayers("hourly");
    const out = noDataNotices(
      [
        entry({
          uid: s.layers[0]!.uid,
          noData: { layerId: "hourly", when: minuteWindow("2026-12-12T10:00Z") },
        }),
      ],
      s,
      config,
      latest,
      coverage,
      active,
    );
    expect(out[0]!.text).toBe("Hourly layer has no data for 12 Dec 2026 10:00 UTC.");
    expect(out[0]!.jump?.end).toBe("2026-12-11T23:50Z");
  });
});

describe("a longer window", () => {
  const taking = {
    ...layers.get("lag"),
    source: { ...source, time: { step: "P1D", window: { day: { min: 1, max: 31 } } } },
  } as LayerConfig;
  const say = (when: When) => {
    const s = withLayers("lag");
    const e = entry({ uid: s.layers[0]!.uid, noData: { layerId: "lag", when } });
    const only = { layers: new Map([["lag", taking]]) } as unknown as Config;
    return noDataNotices([e], s, only, latest, coverage, active)[0]!;
  };
  it("is named by its first and last day, and jumps to the newest day with data", () => {
    const notice = say(dayWindow("2026-12-20", 7));
    expect(notice.text).toBe("Lagging layer has no data for 14 Dec 2026 to 20 Dec 2026.");
    expect(notice.jump).toEqual({ end: "2026-12-10", label: "10 Dec 2026" });
  });
});

describe("a layer with a backup service that has ended", () => {
  const backed = {
    layers: new Map([
      [
        "lag",
        {
          source,
          id: "lag",
          title: "Lagging layer",
          fallbacks: [
            { source, end: "2025-03-01" },
            { source, end: "2026-09-06" },
          ],
        },
      ],
    ]),
  } as unknown as Config;
  const jumpDate = (date: string) => {
    const when = dayWindow(date);
    const s = { ...withLayers("lag"), when };
    const e = entry({ uid: s.layers[0]!.uid, noData: { layerId: "lag", when } });
    return noDataNotices([e], s, backed, latest, coverage, active)[0]!.jump?.end ?? null;
  };

  it("jumps to the backup's last day when the own source failed on a day it should have", () => {
    expect(jumpDate("2026-12-09")).toBe("2026-09-06");
    expect(jumpDate("2026-12-10")).toBe("2026-09-06"); // its latest day itself
  });
  it("offers no day that the hours without data are already on", () => {
    const time = { step: "PT10M", window: { minute: { min: 10, max: 1440 } } };
    const hourly = { layers: new Map([["lag", { ...layers.get("lag"), source: { ...source, time } }]]) };
    const jump = (end: string) => {
      const when = minuteWindow(end, 60);
      const s = { ...withLayers("lag"), when };
      const e = entry({ uid: s.layers[0]!.uid, noData: { layerId: "lag", when } });
      return noDataNotices([e], s, hourly as unknown as Config, latest, coverage, active)[0]!.jump;
    };
    expect(jump("2026-12-10T18:00Z")).toBeNull();
    expect(jump("2026-12-11T18:00Z")).toMatchObject({ end: "2026-12-10" });
  });
  it("still jumps to the own source's last day from a later date", () => {
    expect(jumpDate("2026-12-12")).toBe("2026-12-10");
  });
  it("never offers a day at or after the one that failed", () => {
    expect(jumpDate("2026-09-06")).toBe("2025-03-01");
    expect(jumpDate("2025-01-01")).toBe("2026-12-10"); // no earlier backup day: as before
  });
});

describe("a layer that no service has", () => {
  const gone = createCoverage(latest, {
    generated: "x",
    down: { lag: { state: "removed", since: "2026-12-16" } },
    sources: {},
  });
  it("says so, offers no day, and leads to the description", () => {
    const s = withLayers("lag");
    const e = entry({ uid: s.layers[0]!.uid, noData: { layerId: "lag", when: dayWindow("2026-12-12") } });
    const [n] = noDataNotices([e], s, config, latest, gone, active);
    expect(n!.text).toBe("Lagging layer has no data at the moment: no service can show it.");
    expect(n!.jump).toBeNull();
    expect(n!.explain?.id).toBe("lag");
  });
  it("does not explain a layer that only lacks this day", () => {
    const s = withLayers("lag");
    const e = entry({ uid: s.layers[0]!.uid, noData: { layerId: "lag", when: dayWindow("2026-12-12") } });
    expect(noDataNotices([e], s, config, latest, coverage, active)[0]!.explain).toBeNull();
  });
});

describe("anchorOffset", () => {
  it("is the distance from the viewport bottom to the bar's top", () => {
    expect(anchorOffset(800, { top: 730.4, height: 52 })).toBe(70);
  });
  it("is null when the bar is not on screen", () => {
    expect(anchorOffset(800, null)).toBeNull();
    expect(anchorOffset(800, { top: 0, height: 0 })).toBeNull();
  });
});
