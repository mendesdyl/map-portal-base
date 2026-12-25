// "arcgis-image": an ArcGIS ImageServer/MapServer export endpoint, asked
// for as tiles: one image per view would stop at the date line and be fetched again on every move.
// The day or slot goes in `time=` as epoch ms, a window as its first and last one. A status error appears when nothing in view could be loaded.
import type ImageTile from "ol/ImageTile";
import TileLayer from "ol/layer/Tile";
import TileArcGISRest from "ol/source/TileArcGISRest";
import type Tile from "ol/Tile";
import TileState from "ol/TileState";
import { isCorsHost } from "../../core/config";
import type { ArcGisImageSource, When } from "../../core/types";
import { windowMillis } from "../../time/calendar";
import { momentOf } from "../../time/window";
import type { LayerFactory } from "../registry";
import { focusTiles } from "../tileFocus";
import { reportTiles } from "./tileReports";

/** OpenLayers wants the service root and appends `/export` or `/exportImage` itself. */
export function serviceRoot(url: string): string {
  return url.replace(/\/export(Image)?\/?$/, "");
}

/** Request params: the layer's own params plus `time=` for dated services. */
export function imageParams(src: ArcGisImageSource, when: When) {
  const params: Record<string, string | number> = { ...src.params };
  if (src.time) params["time"] = src.time.window ? windowMillis(when).join(",") : Date.parse(momentOf(when));
  return params;
}

export const arcgisImageLayer: LayerFactory = (cfg, inst, when, ctx) => {
  const src = cfg.source as ArcGisImageSource;
  const title = cfg.shortTitle ?? cfg.title;
  /** Tiles not asked for because the service key is missing: that says nothing about the service. */
  const keyless = new WeakSet<Tile>();
  const source = new TileArcGISRest({
    url: serviceRoot(src.url),
    params: imageParams(src, when),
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
    update(_inst, next) {
      const params = imageParams(src, next);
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
};
