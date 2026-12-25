import type TileLayer from "ol/layer/Tile";
import type TileArcGISRest from "ol/source/TileArcGISRest";
import { get as getProjection } from "ol/proj";
import { describe, expect, it, vi } from "vitest";
import app from "../../../public/config/app.json";
import type { AppConfig, AppState, LayerConfig, LayerInstance } from "../../core/types";
import { millis } from "../../time/calendar";
import { getLayerFactory, type LayerContext } from "../registry";
import { serviceRoot } from "./arcgisImage";
import "./index";

const image = {
  id: "daily",
  title: "Daily image",
  group: "imagery",
  kind: "imagery",
  status: "active",
  source: {
    type: "arcgis-image",
    url: "https://images.example/arcgis/rest/services/daily/ImageServer/exportImage",
    params: { f: "image", format: "png32" },
    time: { step: "P1D" },
  },
} as LayerConfig;
const ctx = (): LayerContext =>
  ({ app: app as unknown as AppConfig, status: vi.fn(), clearStatus: vi.fn(), snapshots: {} }) as never;
const st = (date: string) => ({ date, time: null }) as unknown as AppState;
const mk = (id: string): LayerInstance => ({ uid: `u-${id}`, id, opacity: 1, visible: true });

describe("arcgis-image factory", () => {
  it("strips the export endpoint so OpenLayers can add it", () => {
    expect(serviceRoot("https://h/x/ImageServer/exportImage")).toBe("https://h/x/ImageServer");
    expect(serviceRoot("https://h/x/MapServer/export")).toBe("https://h/x/MapServer");
  });

  it("requests the selected date as epoch milliseconds and follows date changes", () => {
    const c = ctx();
    const h = getLayerFactory("arcgis-image")!(image, mk(image.id), st("2026-12-10"), c);
    const source = (h.layer as TileLayer<TileArcGISRest>).getSource()!;
    expect(source.getParams()["time"]).toBe(millis("2026-12-10"));
    expect(source.getParams()["f"]).toBe("image");
    h.update(mk(image.id), st("2026-12-09"));
    expect(source.getParams()["time"]).toBe(millis("2026-12-09"));
  });

  it("continues across the date line", () => {
    const h = getLayerFactory("arcgis-image")!(image, mk(image.id), st("2026-12-10"), ctx());
    const source = (h.layer as TileLayer<TileArcGISRest>).getSource()!;
    expect(source.getWrapX()).toBe(true);
    // The column left of the map's edge is the last one of the world.
    const proj = getProjection("EPSG:3857")!;
    const url = source.getTileUrlFunction()(
      source.getTileCoordForTileUrlFunction([3, -1, 3], proj)!,
      1,
      proj,
    )!;
    const [w, , e] = new URL(url).searchParams.get("bbox")!.split(",").map(Number) as number[];
    expect(w).toBeCloseTo(15028131, -1);
    expect(e).toBeCloseTo(20037508, -1);
    h.dispose?.();
  });
});
