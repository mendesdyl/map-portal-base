import { describe, expect, it } from "vitest";
import type { AppConfig, AppState, LayerConfig, LayerInstance } from "../core/types";
import { legendOf, type LegendRequest } from "./legend";

const cfg = {
  id: "a",
  source: { type: "kml", url: "u" },
  legend: { url: "https://a.example/legend.png" },
} as unknown as LayerConfig;
const request: LegendRequest = {
  cfg,
  inst: { uid: "u", id: "a", palette: "turbo" } as LayerInstance,
  state: { date: "2026-12-10" } as AppState,
  app: {} as AppConfig,
};

describe("legendOf", () => {
  it("is the config's own image, or none, without a builder", () => {
    expect(legendOf(undefined, request)).toEqual({ image: "https://a.example/legend.png" });
    const bare = { ...cfg, legend: undefined } as unknown as LayerConfig;
    expect(legendOf(undefined, { ...request, cfg: bare })).toEqual({ image: null });
  });
  it("lets the source type's builder replace the image", () => {
    const build = (r: LegendRequest) => ({ image: `${r.cfg.legend?.url}?palette=${r.inst.palette}` });
    expect(legendOf(build, request).image).toBe("https://a.example/legend.png?palette=turbo");
  });
  it("keeps the config's image when the builder only adds a caption", () => {
    expect(legendOf((r) => ({ caption: `file of ${r.state.date}` }), request)).toEqual({
      image: "https://a.example/legend.png",
      caption: "file of 2026-12-10",
    });
  });
});
