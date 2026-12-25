import { describe, expect, it } from "vitest";
import { defaultState } from "./initialState";
import type { Config } from "./types";

const config = {
  app: {
    view: { center: [-68, 23], zoom: 3 },
    defaultBasemap: "esri",
    defaultDaysBack: 2,
    featuredLayers: ["a", "b", "missing"],
  },
  layers: new Map([
    ["a", {}],
    ["b", {}],
  ]),
} as unknown as Config;

describe("defaultState", () => {
  it("uses config defaults and today − defaultDaysBack (UTC)", () => {
    const s = defaultState(config, new Date("2026-12-14T12:00:00Z"), () => 0);
    expect(s).toMatchObject({
      view: { center: [-68, 23], zoom: 3 },
      when: { unit: "day", end: "2026-12-12", days: 1 },
      basemap: "esri",
    });
  });
  it("picks one featured layer that exists", () => {
    expect(defaultState(config, new Date(), () => 0.99).layers.map((l) => l.id)).toEqual(["b"]);
    const s = defaultState(config, new Date(), () => 0);
    expect(s.selected).toBe(s.layers[0]?.uid);
  });
});
