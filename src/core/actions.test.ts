import { describe, expect, it } from "vitest";
import {
  addLayer,
  clearLayers,
  cloneAt,
  moveLayer,
  removeLayers,
  setView,
  setWhen,
  toggleLayer,
  updateLayer,
} from "./actions";
import { dayWindow, minuteWindow, moveEnd } from "../time/window";
import type { AppState, LayerConfig } from "./types";

const cfg = (id: string, exclusiveGroup?: string): LayerConfig => ({
  id,
  title: id,
  group: "g",
  kind: "data",
  status: "active",
  source: { type: "arcgis-featureserver", url: "x" },
  ...(exclusiveGroup ? { exclusiveGroup } : {}),
});
const table = new Map([
  ["a", cfg("a")],
  ["b", cfg("b")],
  ["tc1", cfg("tc1", "tc")],
  ["tc2", cfg("tc2", "tc")],
]);
const lookup = (id: string) => table.get(id);
const base: AppState = {
  view: { center: [0, 0], zoom: 3 },
  when: dayWindow("2026-12-14"),
  basemap: "x",
  layers: [],
  selected: null,
};

describe("layer actions", () => {
  it("adds on top and selects", () => {
    const s = addLayer(addLayer(base, lookup, "a"), lookup, "b");
    expect(s.layers.map((l) => l.id)).toEqual(["a", "b"]);
    expect(s.selected).toBe(s.layers[1]?.uid);
  });
  it("ignores unknown ids", () => {
    expect(addLayer(base, lookup, "nope")).toBe(base);
  });
  it("does not duplicate a live layer", () => {
    const s = addLayer(base, lookup, "a");
    expect(addLayer(s, lookup, "a").layers).toHaveLength(1);
  });
  it("keeps one layer per exclusive group", () => {
    const s = addLayer(addLayer(addLayer(base, lookup, "tc1"), lookup, "a"), lookup, "tc2");
    expect(s.layers.map((l) => l.id)).toEqual(["a", "tc2"]);
  });
  it("toggles", () => {
    const on = toggleLayer(base, lookup, "a");
    expect(on.layers).toHaveLength(1);
    expect(toggleLayer(on, lookup, "a").layers).toHaveLength(0);
  });
  it("removes and reselects the top layer", () => {
    const s = addLayer(addLayer(base, lookup, "a"), lookup, "b");
    const r = removeLayers(s, [s.selected!]);
    expect(r.layers.map((l) => l.id)).toEqual(["a"]);
    expect(r.selected).toBe(r.layers[0]?.uid);
  });
  it("updates style and opacity immutably", () => {
    const s = addLayer(base, lookup, "a");
    const u = updateLayer(s, s.layers[0]!.uid, { opacity: 0.5, palette: "alg" });
    expect(u.layers[0]).toMatchObject({ opacity: 0.5, palette: "alg" });
    expect(s.layers[0]!.opacity).toBe(1);
  });
  it("reorders", () => {
    const s = addLayer(addLayer(base, lookup, "a"), lookup, "b");
    const m = moveLayer(s, s.layers[1]!.uid, 0);
    expect(m.layers.map((l) => l.id)).toEqual(["b", "a"]);
    expect(moveLayer(m, m.layers[0]!.uid, 0)).toBe(m);
  });
  it("clones a study layer pinned to a window, once", () => {
    const s = addLayer(base, lookup, "a");
    const week = dayWindow("2026-12-01", 7);
    const c = cloneAt(s, s.layers[0]!.uid, week);
    expect(c.layers).toHaveLength(2);
    expect(c.layers[1]).toMatchObject({ id: "a", when: week });
    expect(cloneAt(c, s.layers[0]!.uid, { ...week })).toBe(c);
    expect(cloneAt(c, s.layers[0]!.uid, dayWindow("2026-12-01")).layers).toHaveLength(3);
    expect(c.layers[1]!.uid).not.toBe(c.layers[0]!.uid);
    // A pinned clone does not block adding a live copy later.
    expect(addLayer(removeLayers(c, [c.layers[0]!.uid]), lookup, "a").layers).toHaveLength(2);
  });
  it("clears", () => {
    expect(clearLayers(addLayer(base, lookup, "a")).layers).toEqual([]);
    expect(clearLayers(base)).toBe(base);
  });
});

describe("window and view actions", () => {
  describe("never selects the future", () => {
    // At noon it is the 14th in every time zone: today is never later than the user's own day.
    const now = new Date("2026-12-14T12:30:00Z");
    const set = (when: AppState["when"], s = base) => setWhen(s, when, now);
    it("clamps a future day to today", () => {
      expect(set(dayWindow("2026-12-20")).when).toEqual(dayWindow("2026-12-14"));
      expect(set(dayWindow("2026-12-20", 7)).when).toEqual(dayWindow("2026-12-14", 7));
      expect(set(dayWindow("2026-12-10")).when).toEqual(dayWindow("2026-12-10"));
    });
    it("is a no-op when the clamped value equals the state", () => {
      expect(set(dayWindow("2030-01-01"))).toBe(base);
    });
    it("clamps a time later than now on today, not on past days", () => {
      expect(set(minuteWindow("2026-12-14T18:00Z")).when.end).toBe("2026-12-14T12:30Z");
      expect(set(minuteWindow("2026-12-13T18:00Z")).when.end).toBe("2026-12-13T18:00Z");
      expect(set(minuteWindow("2026-12-20T18:00Z", 1440)).when).toEqual(
        minuteWindow("2026-12-14T12:30Z", 1440),
      );
    });
    it("keeps the time of day when the day changes, whatever the layers", () => {
      const t = set(minuteWindow("2026-12-10T18:20Z"));
      expect(set(moveEnd(t.when, "2026-12-11", now), t).when.end).toBe("2026-12-11T18:20Z");
    });
  });
  it("ignores sub-epsilon view changes", () => {
    expect(setView(base, { center: [0, 0], zoom: 3 })).toBe(base);
  });
});
