import { describe, expect, it } from "vitest";
import { dayWindow } from "../time/window";
import { chainLength, covers, layerVia, nextIndex, serviceOf } from "./sourceChain";
import type { AppConfig, LayerConfig, ServiceConfig } from "./types";

const AT = new Date("2026-12-14T12:00:00Z");
const time = { step: "P1D" };
const cfg: LayerConfig = {
  id: "sst",
  title: "SST",
  group: "sst",
  kind: "data",
  status: "active",
  attribution: "Data Office",
  legend: { url: "https://a.example/legend.png" },
  style: { palette: "p", min: 0, max: 1, scale: "linear", sliderMin: 0, sliderMax: 1, units: "K" },
  source: { type: "arcgis-image", url: "https://a.example/ImageServer/exportImage", params: {}, time },
  fallbacks: [
    {
      service: "ended",
      product: "Old",
      end: "2020-01-01",
      source: {
        type: "xyz-time",
        url: "https://b.example/{z}",
        projection: "EPSG:3857",
        tileSize: 256,
        minZoom: 0,
        maxZoom: 7,
      },
    },
    {
      service: "gibs",
      product: "MUR",
      start: "2002-06-01",
      attribution: "NASA",
      source: {
        type: "gibs-wmts",
        url: "https://c.example/{z}",
        layer: "MUR",
        maxZoom: 7,
        colormap: "https://c.example/c.xml",
        time,
      },
    },
  ],
};

describe("source chain", () => {
  it("counts the layer's own source and its fallbacks", () => {
    expect(chainLength(cfg)).toBe(3);
    expect(chainLength({ ...cfg, fallbacks: undefined } as unknown as LayerConfig)).toBe(1);
  });

  it("skips services that do not cover the date", () => {
    expect(covers(cfg, 0, dayWindow("1990-01-01"), AT)).toBe(true);
    expect(nextIndex(cfg, 0, dayWindow("2026-01-01"), AT)).toBe(2);
    expect(nextIndex(cfg, 0, dayWindow("2010-01-01"), AT)).toBe(1);
    expect(nextIndex(cfg, 0, dayWindow("2001-01-01"), AT)).toBe(1);
    expect(nextIndex(cfg, 1, dayWindow("2001-01-01"), AT)).toBeNull();
    expect(nextIndex(cfg, 2, dayWindow("2026-01-01"), AT)).toBeNull();
  });

  it("keeps the layer's identity and palette but uses the fallback's source and credit", () => {
    const via = layerVia(cfg, 2);
    expect(via).toMatchObject({ id: "sst", style: cfg.style, service: "gibs", attribution: "NASA" });
    expect(via.source.type).toBe("gibs-wmts");
    expect(via.legend).toBeUndefined();
    expect(cfg.legend).toBeDefined();
    expect(layerVia(cfg, 2)).toBe(via);
    expect(layerVia(cfg, 0)).toBe(cfg);
  });

  it("takes version and data type from the product drawing", () => {
    const own: LayerConfig = {
      ...cfg,
      version: "2.8",
      dataType: "NRT",
      fallbacks: [cfg.fallbacks![0]!, { ...cfg.fallbacks![1]!, version: "4.1", dataType: "STD" }],
    };
    expect(layerVia(own, 2)).toMatchObject({ version: "4.1", dataType: "STD" });
    const bare = layerVia(own, 1);
    expect(bare).not.toHaveProperty("version");
    expect(bare).not.toHaveProperty("dataType");
    expect(own.version).toBe("2.8");
  });

  it("names the service from the layer, else from its host", () => {
    const svc = (id: string): ServiceConfig => ({ id, name: id, url: "https://x.example" });
    const config = {
      app: { hosts: { "a.example": { cors: false, service: "own" } } } as unknown as AppConfig,
      services: new Map([svc("own"), svc("gibs")].map((s) => [s.id, s])),
    };
    expect(serviceOf(config, cfg)?.id).toBe("own");
    expect(serviceOf(config, layerVia(cfg, 2))?.id).toBe("gibs");
    expect(serviceOf(config, layerVia(cfg, 1))).toBeNull();
  });
});
