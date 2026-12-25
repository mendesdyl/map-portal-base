import { describe, expect, it } from "vitest";
import { dayWindow, minuteWindow } from "../time/window";
import { lastCoveredDay, layerCoverage as coverageAt, showsDates, type CoverageFacts } from "./coverage";
import type { LayerConfig, LayerFallback, When } from "./types";

const TCHP = "https://a.example/TCHP/ImageServer";
const weekly = (over: Partial<LayerFallback> = {}): LayerFallback => ({
  service: "backup",
  product: "Weekly heat potential",
  source: { type: "arcgis-image", url: `${TCHP}/exportImage`, params: {}, time: { step: "P7D" } },
  start: "1993-01-04",
  end: "2026-09-06",
  ...over,
});
const layer = (over: Partial<LayerConfig> = {}): LayerConfig =>
  ({
    id: "heat",
    title: "Heat content",
    kind: "data",
    status: "active",
    source: { type: "arcgis-image", url: "https://h/OHC/exportImage", params: {}, time: { step: "P1D" } },
    ...over,
  }) as unknown as LayerConfig;
/** The same layer, when each of its services takes windows of 1 to 31 days. */
const taking = (l: LayerConfig): LayerConfig => {
  const wide = <S extends LayerConfig["source"]>(source: S) =>
    ({ ...source, time: { step: "P1D", window: { day: { min: 1, max: 31 } } } }) as S;
  return {
    ...l,
    source: wide(l.source),
    ...(l.fallbacks ? { fallbacks: l.fallbacks.map((f) => ({ ...f, source: wide(f.source) })) } : {}),
  };
};
const layerCoverage = (l: LayerConfig, facts: CoverageFacts, when: When) =>
  coverageAt(l, facts, when, new Date("2026-12-23T12:00:00Z"));
const own = { start: "2024-01-15", latest: "2026-12-13" };
const removed = { state: "removed", since: "2026-12-16" } as const;

describe("layerCoverage", () => {
  it("covers the days of the layer's own files", () => {
    expect(layerCoverage(layer(), { own }, dayWindow("2026-12-13"))).toMatchObject({
      covered: true,
      none: false,
      range: { start: "2024-01-15", end: "2026-12-13" },
    });
    expect(layerCoverage(layer(), { own }, dayWindow("2026-12-14")).covered).toBe(false);
    expect(layerCoverage(layer(), { own }, dayWindow("2024-01-14")).covered).toBe(false);
  });
  it("spans every service that works", () => {
    const c = layerCoverage(layer({ fallbacks: [weekly()] }), { own }, dayWindow("2020-05-05"));
    expect(c.range).toEqual({ start: "1993-01-04", end: "2026-12-13" });
    expect(c.covered).toBe(true);
  });
  it("leaves only the backup's dates when the layer's own files are gone", () => {
    const c = layerCoverage(
      layer({ fallbacks: [weekly()] }),
      { own, down: removed },
      dayWindow("2026-12-01"),
    );
    expect(c.range).toEqual({ start: "1993-01-04", end: "2026-09-06" });
    expect(c.covered).toBe(false);
    expect(c.none).toBe(false);
  });
  it("uses a growing backup's newest day as the service publishes it", () => {
    const f = weekly();
    delete f.end;
    const sources = { [TCHP]: { start: "1993-01-04", end: "2026-12-20" } };
    const c = layerCoverage(layer({ fallbacks: [f] }), { down: removed, sources }, dayWindow("2026-12-22"));
    expect(c.range.end).toBe("2026-12-20");
    expect(c.covered).toBe(false);
  });
  it("never goes past the end config sets for a backup", () => {
    const sources = { [TCHP]: { start: "1990-01-01", end: "2026-12-20" } };
    const c = layerCoverage(
      layer({ fallbacks: [weekly()] }),
      { down: removed, sources },
      dayWindow("2026-12-01"),
    );
    expect(c.range).toEqual({ start: "1993-01-04", end: "2026-09-06" });
  });
  it("has no data at all when the only source is gone", () => {
    const c = layerCoverage(layer(), { own, down: removed }, dayWindow("2026-12-13"));
    expect(c).toMatchObject({ none: true, covered: false, range: { start: null, end: null } });
  });
  it("assumes data where nothing is known", () => {
    expect(layerCoverage(layer(), {}, dayWindow("2026-12-22"))).toMatchObject({ covered: true, none: false });
  });
  it("compares a bare year at year precision", () => {
    const l = layer({ status: "ended", title: "Blended (2002-2016)" });
    expect(layerCoverage(l, {}, dayWindow("2016-12-31")).covered).toBe(true);
    expect(layerCoverage(l, {}, dayWindow("2017-01-01")).covered).toBe(false);
    expect(layerCoverage(l, {}, dayWindow("2002-01-01")).covered).toBe(true);
  });
});

describe("days missing within a service's dates", () => {
  const l = layer({ fallbacks: [weekly({ end: "2026-09-06" })] });
  const sources = {
    [TCHP]: { start: "1993-01-04", end: "2026-09-06", gaps: ["2020-05-09", "2020-06-01/2020-06-04"] },
  };
  const at = (date: string) => layerCoverage(l, { down: removed, sources }, dayWindow(date));
  it("count as days without data", () => {
    expect(at("2020-05-08").covered).toBe(true);
    expect(at("2020-05-09").covered).toBe(false);
    expect(at("2020-06-04").covered).toBe(false);
    expect(at("2020-06-05").covered).toBe(true);
    expect(at("2020-05-09").spans.map((s) => s.lacks)).toEqual([false, true]);
  });
  it("offer the day before them", () => {
    expect(lastCoveredDay(at("2020-06-03"), "2020-06-03")).toBe("2020-05-31");
    expect(lastCoveredDay(at("2026-12-01"), "2026-12-01")).toBe("2026-09-06");
  });
  it("count for a window only when none of its days has data", () => {
    const over = (when: When) => layerCoverage(taking(l), { down: removed, sources }, when);
    // 1 to 4 June are missing: 5 days up to the 4th reach back to 31 May.
    expect(over(dayWindow("2020-06-04", 4)).covered).toBe(false);
    expect(over(dayWindow("2020-06-04", 4)).spans[1]?.lacks).toBe(true);
    expect(over(dayWindow("2020-06-04", 5)).covered).toBe(true);
    expect(over(dayWindow("2020-06-04", 5)).spans[1]?.lacks).toBe(false); // so it is still asked
    // A layer that shows one day has nothing for the last one, however long the window is.
    expect(layerCoverage(l, { down: removed, sources }, dayWindow("2020-06-04", 5)).covered).toBe(false);
  });
  it("do not hide another service that has the day", () => {
    expect(layerCoverage(l, { own: { start: "2020-01-01" }, sources }, dayWindow("2020-05-09")).covered).toBe(
      true,
    );
  });
});

describe("a window that reaches past the data", () => {
  it("is covered by a layer that takes it while one of its days has data", () => {
    const over = (l: LayerConfig, when: When) => layerCoverage(l, { own }, when);
    expect(over(taking(layer()), dayWindow("2026-12-15", 7)).covered).toBe(true);
    expect(over(taking(layer()), dayWindow("2026-12-20", 7)).covered).toBe(false);
    expect(over(layer(), dayWindow("2026-12-15", 7)).covered).toBe(false);
  });
  it("says what the layer shows of it", () => {
    const c = layerCoverage(layer(), { own }, minuteWindow("2026-12-13T18:00Z", 1440));
    expect(c.when).toEqual(dayWindow("2026-12-13"));
  });
});

describe("showsDates", () => {
  const shows = (l: LayerConfig, facts: Parameters<typeof layerCoverage>[1], date: string) =>
    showsDates(layerCoverage(l, facts, dayWindow(date)));
  it("stays out of the way while the selected day has data", () => {
    expect(shows(layer(), { own }, "2026-12-13")).toBe(false);
    expect(shows(layer(), {}, "2026-12-13")).toBe(false);
  });
  it("shows for a day without data, an ended product, and a layer with no data", () => {
    expect(shows(layer(), { own }, "2026-12-14")).toBe(true);
    expect(shows(layer({ status: "ended" }), { own }, "2026-12-13")).toBe(true);
    expect(shows(layer(), { own, down: removed }, "2026-12-13")).toBe(true);
  });
  it("stays out of the way for an ended product that a live backup carries on", () => {
    const live = weekly();
    delete live.end;
    const l = layer({ status: "ended", fallbacks: [live] });
    const facts = { own, sources: { [TCHP]: { start: "1993-01-04", end: "2026-12-20" } } };
    expect(shows(l, facts, "2026-12-20")).toBe(false);
    expect(shows(l, facts, "2026-12-22")).toBe(true);
  });
  it("shows when only a backup that stopped is left, even on a day it has", () => {
    expect(shows(layer({ fallbacks: [weekly()] }), { down: removed }, "2020-01-01")).toBe(true);
    expect(shows(layer({ fallbacks: [weekly()] }), { own }, "2020-01-01")).toBe(false);
  });
});

describe("lastCoveredDay", () => {
  const day = (facts: Parameters<typeof layerCoverage>[1], date: string) =>
    lastCoveredDay(layerCoverage(layer({ fallbacks: [weekly()] }), facts, dayWindow(date)), date);
  it("offers the newest day before the selected one", () => {
    expect(day({ own }, "2026-12-22")).toBe("2026-12-13");
    expect(day({ own }, "2026-10-01")).toBe("2026-09-06");
    expect(day({ own, down: removed }, "2026-12-22")).toBe("2026-09-06");
  });
  it("offers the last day of all for a day before everything", () => {
    expect(day({ own, down: removed }, "1980-01-01")).toBe("2026-09-06");
  });
  it("offers nothing when no service has data", () => {
    expect(
      lastCoveredDay(layerCoverage(layer(), { down: removed }, dayWindow("2026-12-22")), "2026-12-22"),
    ).toBeNull();
  });
});
