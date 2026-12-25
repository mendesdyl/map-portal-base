import { describe, expect, it } from "vitest";
import { activeCrop, effectiveStyle, supportsOutsideRange } from "./layerStyle";
import type { LayerConfig, LayerInstance } from "./types";

const cfg = {
  source: { type: "gibs-wmts" },
  style: { palette: "turbo", min: 271, max: 310, scale: "linear" },
} as unknown as LayerConfig;
const picture = { ...cfg, source: { type: "xyz-time" } } as unknown as LayerConfig;
const inst = (over: Partial<LayerInstance> = {}): LayerInstance =>
  ({ uid: "a", id: "a", visible: true, opacity: 1, ...over }) as LayerInstance;

describe("effectiveStyle", () => {
  it("uses config defaults, and the instance's palette, range and scale over them", () => {
    expect(effectiveStyle(cfg, inst())).toEqual({ palette: "turbo", range: [271, 310], scale: "linear" });
    expect(effectiveStyle(cfg, inst({ palette: "alg", range: [280, 290], scale: "log" }))).toEqual({
      palette: "alg",
      range: [280, 290],
      scale: "log",
    });
  });
  it("has a range even for a layer without a style", () => {
    expect(effectiveStyle({ source: cfg.source } as LayerConfig, inst())).toMatchObject({
      range: [0, 1],
      scale: "linear",
    });
  });
});

describe("activeCrop", () => {
  it("needs a layer we paint ourselves and a window inside the range", () => {
    expect([supportsOutsideRange(cfg), supportsOutsideRange(picture)]).toEqual([true, false]);
    expect(activeCrop(cfg, inst({ crop: [290, 300] }))).toEqual([290, 300]);
    expect(activeCrop(cfg, inst({ crop: [260, 300] }))).toEqual([271, 300]);
    expect(activeCrop(picture, inst({ crop: [290, 300] }))).toBeNull();
    expect(activeCrop(cfg, inst())).toBeNull();
    expect(activeCrop(cfg, inst({ range: [280, 285], crop: [290, 300] }))).toBeNull();
  });
});
