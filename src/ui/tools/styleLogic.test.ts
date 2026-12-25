import { describe, expect, it } from "vitest";
import type { LayerConfig } from "../../core/types";
import {
  bandsFor,
  canStyle,
  SLIDER_STEPS,
  checkManualCrop,
  checkManualRange,
  isKelvin,
  kelvinRange,
  paletteChoices,
  positionToValue,
  resetPatch,
  sliderBounds,
  valueToPosition,
} from "./styleLogic";

const b = { min: 270, max: 350 };
const lb = { min: 0.01, max: 100 };

describe("slider mapping", () => {
  it("maps linear ends and middle", () => {
    expect(positionToValue(0, b, "linear")).toBe(270);
    expect(positionToValue(SLIDER_STEPS, b, "linear")).toBe(350);
    expect(positionToValue(SLIDER_STEPS / 2, b, "linear")).toBe(310);
  });
  it("maps log scale geometrically", () => {
    expect(positionToValue(SLIDER_STEPS / 2, lb, "log")).toBeCloseTo(1, 9);
    expect(positionToValue(0, lb, "log")).toBeCloseTo(0.01, 9);
  });
  it("round-trips value to position", () => {
    for (const v of [270, 290.5, 350])
      expect(positionToValue(valueToPosition(v, b, "linear"), b, "linear")).toBeCloseTo(v, 1);
    for (const v of [0.01, 0.3, 10, 100])
      expect(positionToValue(valueToPosition(v, lb, "log"), lb, "log")).toBeCloseTo(v, 1 + (v < 1 ? 1 : 0));
  });
  it("clamps out-of-range values and survives a zero lower bound on log", () => {
    expect(valueToPosition(1000, b, "linear")).toBe(SLIDER_STEPS);
    expect(valueToPosition(-5, b, "linear")).toBe(0);
    expect(Number.isFinite(positionToValue(0, { min: 0, max: 10 }, "log"))).toBe(true);
  });
  it("widens slider bounds to include the active range", () => {
    const cfg = { style: { min: 1, max: 2, sliderMin: 0, sliderMax: 5 } } as LayerConfig;
    expect(sliderBounds(cfg, [1, 2])).toEqual({ min: 0, max: 5 });
    expect(sliderBounds(cfg, [-1, 9])).toEqual({ min: -1, max: 9 });
  });
});

describe("manual range", () => {
  it("accepts a valid range", () => {
    expect(checkManualRange("271", "310.5", "linear")).toEqual({ ok: true, range: [271, 310.5] });
  });
  it("rejects blanks, non-numbers, inverted and non-positive log ranges", () => {
    expect(checkManualRange("", "1", "linear").ok).toBe(false);
    expect(checkManualRange("a", "1", "linear").ok).toBe(false);
    expect(checkManualRange("5", "5", "linear").ok).toBe(false);
    expect(checkManualRange("0", "5", "log").ok).toBe(false);
    expect(checkManualRange("0.01", "5", "log").ok).toBe(true);
  });
});

describe("kelvin", () => {
  it("shows °C and °F only for Kelvin", () => {
    expect(isKelvin("Kelvin")).toBe(true);
    expect(isKelvin("Kelvin / km")).toBe(false);
    expect(kelvinRange([273.15, 310], "Kelvin")).toEqual({
      c: "0.00 °C to 36.85 °C",
      f: "32 °F to 98 °F",
    });
    expect(kelvinRange([0, 1], "m/s")).toBeNull();
  });
});

describe("palette choices and reset", () => {
  const all = [{ id: "a", featured: true }, { id: "b", featured: true }, { id: "z" }];
  it("lists featured palettes, with a non-featured active one first", () => {
    expect(paletteChoices(all, "a").map((p) => p.id)).toEqual(["a", "b"]);
    expect(paletteChoices(all, "z").map((p) => p.id)).toEqual(["z", "a", "b"]);
  });
  it("reset clears palette, range and scale", () => {
    expect(resetPatch()).toEqual({
      palette: undefined,
      range: undefined,
      scale: undefined,
      outside: undefined,
    });
  });
});

describe("checkManualCrop", () => {
  it("accepts a window inside the colour range", () => {
    expect(checkManualCrop("290", "300", [271, 310], "linear")).toEqual({ ok: true, range: [290, 300] });
  });
  it("rejects a window that escapes it, and the usual bad input", () => {
    expect(checkManualCrop("260", "300", [271, 310], "linear").ok).toBe(false);
    expect(checkManualCrop("290", "320", [271, 310], "linear").ok).toBe(false);
    expect(checkManualCrop("300", "290", [271, 310], "linear").ok).toBe(false);
  });
});

describe("layers drawn by a stand-in service", () => {
  const own = {
    style: { min: 0, max: 1 },
    source: { type: "thredds-wms", params: { NUMCOLORBANDS: "20" } },
  } as unknown as LayerConfig;
  const via = (source: object) => ({ ...own, source }) as unknown as LayerConfig;

  it("keeps palette controls only where edits show on the map", () => {
    expect(canStyle(own)).toBe(true);
    expect(canStyle(own, via({ type: "gibs-wmts" }))).toBe(true);
    expect(canStyle(own, via({ type: "xyz-time" }))).toBe(false);
    expect(canStyle(own, via({ type: "arcgis-image" }))).toBe(false);
  });

  it("reads the band count from the layer's own source", () => {
    expect(bandsFor(own)).toBe(20);
  });
});
