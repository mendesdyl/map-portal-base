import type TileLayer from "ol/layer/Tile";
import type TileArcGISRest from "ol/source/TileArcGISRest";
import { get as getProjection } from "ol/proj";
import { describe, expect, it, vi } from "vitest";
import app from "../../../public/config/app.json";
import type { AppConfig, LayerConfig, LayerInstance, When } from "../../core/types";
import { dayWindow, minuteWindow } from "../../time/window";
import type { LayerContext } from "../registry";
import { arcgisImageLayer, serviceRoot } from "./arcgisImage";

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
const mk = (id: string): LayerInstance => ({ uid: `u-${id}`, id, opacity: 1, visible: true });

describe("arcgis-image factory", () => {
  it("strips the export endpoint so OpenLayers can add it", () => {
    expect(serviceRoot("https://h/x/ImageServer/exportImage")).toBe("https://h/x/ImageServer");
    expect(serviceRoot("https://h/x/MapServer/export")).toBe("https://h/x/MapServer");
  });

  it("requests the selected date as epoch milliseconds and follows date changes", () => {
    const c = ctx();
    const h = arcgisImageLayer(image, mk(image.id), dayWindow("2026-12-10"), c);
    const source = (h.layer as TileLayer<TileArcGISRest>).getSource()!;
    expect(source.getParams()["time"]).toBe(Date.UTC(2026, 11, 10));
    expect(source.getParams()["f"]).toBe("image");
    h.update(mk(image.id), dayWindow("2026-12-09"));
    expect(source.getParams()["time"]).toBe(Date.UTC(2026, 11, 9));
  });

  it("asks for the moment of a slot, and for both ends of a window that the layer takes", () => {
    const timed = (time: object) => ({ ...image, source: { ...image.source, time } }) as LayerConfig;
    const timeIn = (cfg: LayerConfig, when: When) => {
      const h = arcgisImageLayer(cfg, mk(cfg.id), when, ctx());
      return (h.layer as TileLayer<TileArcGISRest>).getSource()!.getParams()["time"];
    };
    expect(timeIn(timed({ step: "PT1H" }), minuteWindow("2026-12-10T18:00Z"))).toBe(
      Date.UTC(2026, 11, 10, 18),
    );
    expect(
      timeIn(timed({ step: "P1D", window: { day: { min: 1, max: 31 } } }), dayWindow("2026-12-10", 7)),
    ).toBe(`${Date.UTC(2026, 11, 4)},${Date.UTC(2026, 11, 11) - 1}`);
  });

  it("continues across the date line", () => {
    const h = arcgisImageLayer(image, mk(image.id), dayWindow("2026-12-10"), ctx());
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
