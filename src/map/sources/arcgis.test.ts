// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import app from "../../../public/config/app.json";
import reference from "../../../public/config/layers/reference.json";
import type { AppConfig, AppState, LayerConfig, LayerInstance } from "../../core/types";
import { getLayerFactory, type LayerContext } from "../registry";
import "./index";
import { featureQueryUrl } from "./arcgis";

const appCfg = app as unknown as AppConfig;
const layers = reference.layers as unknown as LayerConfig[];
const find = (id: string) => layers.find((l) => l.id === id)!;
const ctx = (): LayerContext =>
  ({ app: appCfg, status: vi.fn(), clearStatus: vi.fn(), snapshots: {} }) as never;
const st = {} as AppState;
const mk = (id: string): LayerInstance => ({ uid: `u-${id}`, id, opacity: 1, visible: true });
afterEach(() => vi.unstubAllGlobals());

describe("arcgis-mapserver factory", () => {
  it("draws a dynamic MapServer as export images with crossOrigin only for CORS hosts", () => {
    const cfg = find("time-zones");
    const h = getLayerFactory("arcgis-mapserver")!(cfg, mk(cfg.id), st, ctx());
    const source = (
      h.layer as unknown as { getSource(): import("ol/source/ImageArcGISRest").default }
    ).getSource();
    expect(source.getUrl()).toBe(
      "https://sampleserver6.arcgisonline.com/arcgis/rest/services/WorldTimeZones/MapServer",
    );
    expect((source as unknown as { crossOrigin_?: string }).crossOrigin_).toBe("anonymous"); // marked CORS in app.json
    expect(source.getParams()).toMatchObject({ FORMAT: "png32", TRANSPARENT: "true" });
  });

  it("does not set crossOrigin on a host that is not CORS-enabled", () => {
    const cfg = {
      ...find("time-zones"),
      source: { type: "arcgis-mapserver", url: "https://closed.example/arcgis/rest/services/x/MapServer" },
    } as LayerConfig;
    const h = getLayerFactory("arcgis-mapserver")!(cfg, mk("x"), st, ctx());
    const source = (
      h.layer as unknown as { getSource(): import("ol/source/ImageArcGISRest").default }
    ).getSource();
    expect((source as unknown as { crossOrigin_?: string }).crossOrigin_ ?? null).toBeNull();
  });

  it("uses the tile cache URL when tiled", () => {
    const cfg = {
      ...find("time-zones"),
      source: {
        type: "arcgis-mapserver",
        url: "https://sampleserver6.arcgisonline.com/arcgis/rest/services/a/MapServer/",
        tiled: true,
      },
    } as LayerConfig;
    const h = getLayerFactory("arcgis-mapserver")!(cfg, mk("x"), st, ctx());
    const source = (h.layer as unknown as { getSource(): import("ol/source/XYZ").default }).getSource();
    expect(source.getUrls()).toEqual([
      "https://sampleserver6.arcgisonline.com/arcgis/rest/services/a/MapServer/tile/{z}/{y}/{x}",
    ]);
  });
});

describe("arcgis-featureserver factory", () => {
  it("builds a bbox query in Web Mercator, simplified to the view resolution", () => {
    const u = new URL(featureQueryUrl("https://s/FeatureServer/0/", [1, 2, 3, 4], 611.5));
    expect(u.pathname).toBe("/FeatureServer/0/query");
    expect(u.searchParams.get("f")).toBe("json");
    expect(u.searchParams.get("outSR")).toBe("3857");
    expect(u.searchParams.get("maxAllowableOffset")).toBe("611.5");
    expect(JSON.parse(u.searchParams.get("geometry")!)).toMatchObject({ xmin: 1, ymax: 4 });
  });

  it("loads features for the view and reports service errors", async () => {
    const esri = {
      objectIdFieldName: "OBJECTID",
      geometryType: "esriGeometryPolyline",
      spatialReference: { wkid: 3857 },
      features: [
        {
          attributes: { OBJECTID: 7 },
          geometry: {
            paths: [
              [
                [0, 0],
                [100000, 100000],
              ],
            ],
          },
        },
      ],
    };
    const urls: string[] = [];
    vi.stubGlobal("fetch", (u: string) => {
      urls.push(u);
      return Promise.resolve(new Response(JSON.stringify(esri)));
    });
    const cfg = find("earthquakes");
    const c = ctx();
    const h = getLayerFactory("arcgis-featureserver")!(cfg, mk(cfg.id), st, c);
    const source = (h.layer as unknown as { getSource(): import("ol/source/Vector").default }).getSource();
    source.loadFeatures([0, 0, 1e6, 1e6], 1000, (await import("ol/proj")).get("EPSG:3857")!);
    await new Promise((r) => setTimeout(r, 20));
    expect(urls[0]).toContain("USGS_Seismic_Data_v1/FeatureServer/0/query");
    expect(source.getFeatures()).toHaveLength(1);
    expect(source.getFeatures()[0]!.getId()).toBe(7);

    vi.stubGlobal("fetch", () =>
      Promise.resolve(new Response(JSON.stringify({ error: { message: "Invalid query" } }))),
    );
    source.loadFeatures([2e6, 2e6, 3e6, 3e6], 1000, (await import("ol/proj")).get("EPSG:3857")!);
    await new Promise((r) => setTimeout(r, 20));
    expect(c.status).toHaveBeenCalledWith(
      expect.objectContaining({ level: "error", text: expect.stringContaining("Invalid query") }),
    );
  });

  it("every configured ArcGIS layer has a factory", () => {
    for (const l of layers.filter((l) => l.source.type.startsWith("arcgis-")))
      expect(getLayerFactory(l.source.type), l.id).toBeTypeOf("function");
  });
});
