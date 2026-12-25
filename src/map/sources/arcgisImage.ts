// "arcgis-image": an ArcGIS ImageServer/MapServer export endpoint (NNVL imagery and heat content), asked
// for as tiles: one image per view would stop at the date line and be fetched again on every move.
// The date goes in `time=` as epoch ms. A status error appears when nothing in view could be loaded.
import type ImageTile from "ol/ImageTile";
import TileLayer from "ol/layer/Tile";
import TileArcGISRest from "ol/source/TileArcGISRest";
import type Tile from "ol/Tile";
import TileState from "ol/TileState";
import { isCorsHost } from "../../core/config";
import type { ArcGisImageSource, LayerConfig, LayerInstance, AppState } from "../../core/types";
import { millis } from "../../time/calendar";
import { registerLayerFactory } from "../registry";
import { focusTiles } from "../tileFocus";
import { reportTiles } from "./tileReports";

/** OpenLayers wants the service root and appends `/export` or `/exportImage` itself. */
export function serviceRoot(url: string): string {
  return url.replace(/\/export(Image)?\/?$/, "");
}

/** Request params for a date: the layer's own params plus `time=` for dated services. */
export function imageParams(src: ArcGisImageSource, inst: LayerInstance, state: AppState) {
  const params: Record<string, string | number> = { ...src.params };
  if (src.time) params["time"] = millis(inst.date ?? state.date);
  return params;
}

registerLayerFactory("arcgis-image", (cfg: LayerConfig, inst, state, ctx) => {
  const src = cfg.source as ArcGisImageSource;
  const title = cfg.shortTitle ?? cfg.title;
  /** Tiles not asked for because the service key is missing: that says nothing about the service. */
  const keyless = new WeakSet<Tile>();
  const source = new TileArcGISRest({
    url: serviceRoot(src.url),
    params: imageParams(src, inst, state),
    tileLoadFunction: (tile, url) => {
      const keyed = ctx.withKey ? ctx.withKey(cfg, url, inst.uid) : url;
      if (keyed === undefined) {
        keyless.add(tile);
        tile.setState(TileState.ERROR);
      } else ((tile as ImageTile).getImage() as HTMLImageElement).src = keyed;
    },
    crossOrigin: isCorsHost(ctx.app, src.url) ? "anonymous" : undefined,
    attributions: cfg.attribution,
    transition: 0,
  });
  const layer = new TileLayer({ source });

  const reports = reportTiles(source, ctx, inst.uid, title, (tile) => keyless.has(tile));
  const unfocus = focusTiles(source, layer, ctx);
  return {
    layer,
    update(next, st) {
      const params = imageParams(src, next, st);
      if (params["time"] === source.getParams()["time"]) return;
      reports.reset();
      source.updateParams(params);
    },
    dispose() {
      unfocus();
      reports.dispose();
      source.dispose();
    },
  };
});
