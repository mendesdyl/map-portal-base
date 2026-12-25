// The real tile trackers feeding a ChainRun: tiles cancelled for leaving the view are not failures.
import type TileSource from "ol/source/Tile";
import type TileArcGISRest from "ol/source/TileArcGISRest";
import type Tile from "ol/Tile";
import TileState from "ol/TileState";
import { describe, expect, it, vi } from "vitest";
import app from "../../public/config/app.json";
import type { AppConfig, AppState, LayerConfig, LayerInstance } from "../core/types";
import type { LayerContext } from "./registry";
import { arcgisImageLayer } from "./sources/arcgisImage";
import { xyzTimeLayer } from "./sources/xyzTime";

vi.mock("./tileFocus", () => ({ focusTiles: () => () => {}, wasCancelled: () => true }));

const xyz = {
  id: "x",
  title: "X",
  source: {
    type: "xyz-time",
    url: "https://x.test/{z}/{x}/{y}.png",
    projection: "EPSG:3857",
    tileSize: 256,
    minZoom: 0,
    maxZoom: 5,
  },
} as unknown as LayerConfig;

const arcgis = {
  id: "i",
  title: "I",
  source: { type: "arcgis-image", url: "https://i.test/ImageServer/exportImage", params: {} },
} as unknown as LayerConfig;

describe.each([
  { cfg: xyz, factory: xyzTimeLayer },
  { cfg: arcgis, factory: arcgisImageLayer },
])("cancelled tiles ($cfg.source.type)", ({ cfg, factory }) => {
  it("are asked for, never reported as failed, and leave nothing pending", () => {
    const health = vi.fn();
    const clearStatus = vi.fn();
    const status = vi.fn();
    const ctx = { app: app as unknown as AppConfig, status, clearStatus, health } as unknown as LayerContext;
    const inst: LayerInstance = { uid: "u", id: cfg.id, opacity: 1, visible: true };
    const h = factory(cfg, inst, { date: "2026-12-01", time: null } as AppState, ctx);
    const source = (h.layer as unknown as { getSource(): TileSource }).getSource();
    const tiles = [{}, {}, {}, {}] as Tile[];
    for (const tile of tiles) source.dispatchEvent({ type: "tileloadstart", tile } as never);
    for (const tile of tiles) source.dispatchEvent({ type: "tileloaderror", tile } as never);
    expect(health.mock.calls.map((c) => c[1])).toEqual(["request", "request", "request", "request"]);
    expect(clearStatus).toHaveBeenCalledWith("u");
    expect(status.mock.calls.every((c) => c[0].level === "busy")).toBe(true);
    h.dispose?.();
  });
});

describe("a keyed image layer without its key", () => {
  it("sends nothing, and counts it neither as an answer nor as a failure", () => {
    const health = vi.fn();
    const ctx = {
      app: app as unknown as AppConfig,
      status: vi.fn(),
      clearStatus: vi.fn(),
      health,
      withKey: () => undefined,
    } as unknown as LayerContext;
    const inst: LayerInstance = { uid: "u", id: "i", opacity: 1, visible: true };
    const h = arcgisImageLayer(arcgis, inst, { date: "2026-12-01", time: null } as AppState, ctx);
    const source = (h.layer as unknown as { getSource(): TileArcGISRest }).getSource();
    const img = { src: "" };
    const tile = { getImage: () => img, setState: vi.fn() } as unknown as Tile;
    source.dispatchEvent({ type: "tileloadstart", tile } as never);
    source.getTileLoadFunction()(tile, "https://i.test/x");
    expect(img.src).toBe("");
    expect(tile.setState).toHaveBeenCalledWith(TileState.ERROR);
    source.dispatchEvent({ type: "tileloaderror", tile } as never);
    expect(health.mock.calls.map((c) => c[1])).toEqual(["request"]);
    expect(ctx.status).not.toHaveBeenCalledWith(expect.objectContaining({ level: "error" }));
    h.dispose?.();
  });
});
