import { describe, expect, it } from "vitest";
import type { SnapshotPointsSource } from "../../core/types";
import { pointFeatures, pointStyle } from "./snapshotPoints";

const src: SnapshotPointsSource = {
  type: "snapshot-points",
  file: "sdd-ponds.json",
  records: "ponds",
  symbol: { radius: 5 },
  classes: {
    field: "sdd",
    missing: { label: "No data", color: "grey" },
    breaks: [
      { label: "Low", max: 1, color: "red" },
      { label: "High", color: "blue" },
    ],
  },
};
const json = {
  ponds: [
    { id: "A-1", name: "One", lon: -70.3, lat: 41.7, sdd: 0.4 },
    { id: "A-2", name: "Two", lon: -70.4, lat: 41.6, sdd: 4 },
    { id: "A-3", name: "Three", lon: -70.5, lat: 41.5, sdd: null },
    { id: "A-4", name: "No position", lon: null, lat: 41.5, sdd: 1 },
  ],
};

describe("pointFeatures", () => {
  it("makes a feature per record with a position, keyed by id, with every field as a property", () => {
    const fs = pointFeatures(json, src);
    expect(fs.map((f) => f.getId())).toEqual(["A-1", "A-2", "A-3"]);
    expect(fs[0]!.get("name")).toBe("One");
    expect(fs[0]!.getGeometry()!.getCoordinates()[0]).toBeCloseTo(-7825760, -2);
  });
  it("tells an empty list from a file that cannot be read", () => {
    expect(pointFeatures({ ponds: [] }, src)).toEqual([]);
    for (const bad of [{}, null, [], { ponds: {} }])
      expect(() => pointFeatures(bad, src)).toThrow("not a list of ponds");
    for (const ponds of [[null], [{ id: "A-1", lon: "10", lat: "20" }]])
      expect(() => pointFeatures({ ponds }, src)).toThrow("none of the ponds can be read");
  });
});

describe("pointStyle", () => {
  it("colours each feature by its class and reuses styles", () => {
    const fs = pointFeatures(json, src);
    const style = pointStyle(src);
    const fill = (i: number) => {
      const s = style(fs[i]!) as import("ol/style").Style;
      return (s.getImage() as import("ol/style").Circle).getFill()!.getColor();
    };
    expect(fill(0)).toBe("red");
    expect(fill(1)).toBe("blue");
    expect(fill(2)).toBe("grey");
    expect(style(fs[0]!)).toBe(style(fs[0]!));
  });
  it("uses the symbol fill when the layer has no classes", () => {
    const plain = { ...src, classes: undefined, symbol: { fill: "orange" } };
    const f = pointFeatures(json, plain)[0]!;
    const s = pointStyle(plain)(f) as import("ol/style").Style;
    expect((s.getImage() as import("ol/style").Circle).getFill()!.getColor()).toBe("orange");
  });
});
