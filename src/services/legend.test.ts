import { describe, expect, it } from "vitest";
import type { AppConfig, AppState, LayerConfig, LayerInstance } from "../core/types";
import { legendCaption, legendUrl, registerLegendBuilder, registerLegendCaption } from "./legend";

const cfg = (type: string) =>
  ({ id: "a", source: { type }, legend: { url: "https://a.example/legend.png" } }) as unknown as LayerConfig;
const inst = { uid: "u", id: "a", palette: "turbo" } as LayerInstance;
const state = { date: "2026-12-10" } as AppState;
const app = {} as AppConfig;

describe("legend images", () => {
  it("are the config's own, or none, unless the source type registers a builder", () => {
    expect(legendUrl(cfg("kml"), inst, state, app)).toBe("https://a.example/legend.png");
    expect(legendUrl({ ...cfg("kml"), legend: undefined } as unknown as LayerConfig, inst, state, app)).toBe(
      null,
    );
    expect(legendCaption(cfg("kml"), inst, state)).toBeNull();
    registerLegendBuilder("arcgis-image", (c, i) => `${c.legend?.url}?palette=${i.palette}`);
    registerLegendCaption("arcgis-image", (_c, _i, s) => `file of ${s.date}`);
    expect(legendUrl(cfg("arcgis-image"), inst, state, app)).toBe(
      "https://a.example/legend.png?palette=turbo",
    );
    expect(legendCaption(cfg("arcgis-image"), inst, state)).toBe("file of 2026-12-10");
    expect(legendUrl(cfg("kml"), inst, state, app)).toBe("https://a.example/legend.png");
  });
});
