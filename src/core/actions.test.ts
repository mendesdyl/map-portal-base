import { describe, expect, it } from "vitest";
import {
  addLayer,
  clearLayers,
  cloneAtDate,
  moveLayer,
  removeLayers,
  setDate,
  setDateEnd,
  setView,
  toggleLayer,
  updateLayer,
} from "./actions";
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
  date: "2026-12-14",
  time: null,
  dateEnd: null,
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
  it("clones a study layer pinned to a date", () => {
    const s = addLayer(base, lookup, "a");
    const c = cloneAtDate(s, s.layers[0]!.uid, "2026-12-01");
    expect(c.layers).toHaveLength(2);
    expect(c.layers[1]).toMatchObject({ id: "a", date: "2026-12-01" });
    expect(c.layers[1]!.uid).not.toBe(c.layers[0]!.uid);
    // A pinned clone does not block adding a live copy later.
    expect(addLayer(removeLayers(c, [c.layers[0]!.uid]), lookup, "a").layers).toHaveLength(2);
  });
  it("clears", () => {
    expect(clearLayers(addLayer(base, lookup, "a")).layers).toEqual([]);
    expect(clearLayers(base)).toBe(base);
  });
});

describe("date and view actions", () => {
  it("drops a range end that falls before the new date", () => {
    const later = new Date("2026-12-31T12:00:00Z");
    const r = setDateEnd(base, "2026-12-20", later);
    expect(setDate(r, "2026-12-25", null, later).dateEnd).toBeNull();
    expect(setDate(r, "2026-12-15", null, later).dateEnd).toBe("2026-12-20");
  });
  describe("never selects the future", () => {
    const now = new Date("2026-12-14T09:30:00Z");
    it("clamps a future date to today", () => {
      expect(setDate(base, "2026-12-20", null, now).date).toBe("2026-12-14");
      expect(setDate(base, "2026-12-10", null, now).date).toBe("2026-12-10");
    });
    it("is a no-op when the clamped value equals the state", () => {
      expect(setDate(base, "2030-01-01", base.time, now)).toBe(base);
    });
    it("clamps a time later than now on today, not on past days", () => {
      expect(setDate(base, "2026-12-14", "18:00", now)).toMatchObject({ date: "2026-12-14", time: "09:30" });
      expect(setDate(base, "2026-12-13", "18:00", now)).toMatchObject({ date: "2026-12-13", time: "18:00" });
      expect(setDate(base, "2026-12-20", "18:00", now)).toMatchObject({ date: "2026-12-14", time: "09:30" });
    });
    it("keeps the time of day when the date changes, whatever the layers", () => {
      const t = setDate(base, "2026-12-10", "18:20", now);
      expect(setDate(t, "2026-12-11", t.time, now)).toMatchObject({ date: "2026-12-11", time: "18:20" });
    });
    it("caps the range end at today", () => {
      expect(setDateEnd(base, "2026-12-25", now).dateEnd).toBe("2026-12-14");
    });
  });
  it("clamps a range end to the start date", () => {
    expect(setDateEnd(base, "2026-12-01").dateEnd).toBe("2026-12-14");
  });
  it("ignores sub-epsilon view changes", () => {
    expect(setView(base, { center: [0, 0], zoom: 3 })).toBe(base);
  });
});
