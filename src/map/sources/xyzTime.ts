// "xyz-time": date/time addressed raster tiles (true colour, geostationary imagery, masks).
// Many services publish tiles only where there is data, so missing
// tiles (404) are normal: they stay blank and never raise a status error. OpenLayers reprojects tiles
// in another projection than the map's. crossOrigin is set only for hosts marked CORS-enabled, because
// reprojection needs readable pixels but a crossOrigin request to a non-CORS host breaks the layer.
import TileLayer from "ol/layer/Tile";
import type { TileSourceEvent } from "ol/source/Tile";
import XYZ from "ol/source/XYZ";
import type Tile from "ol/Tile";
import { isCorsHost } from "../../core/config";
import type { When, XyzTimeSource } from "../../core/types";
import { sameWhen, whenText } from "../../time/window";
import type { LayerFactory } from "../registry";
import { focusTiles, wasCancelled } from "../tileFocus";
import { tilingOptions } from "../tiling";
import { tileUrl } from "./xyzTimeParams";

export const xyzTimeLayer: LayerFactory = (cfg, inst, when, ctx) => {
  const src = cfg.source as XyzTimeSource;
  const title = cfg.shortTitle ?? cfg.title;

  let shown = when;
  const keyed = (u: string) => (ctx.withKey ? ctx.withKey(cfg, u, inst.uid) : u);
  const urlFn = (w: When) => (tc: number[] | null) =>
    tc ? keyed(tileUrl(src, w, [tc[0] as number, tc[1] as number, tc[2] as number])) : undefined;

  const source = new XYZ({
    ...tilingOptions(src),
    minZoom: src.minZoom,
    maxZoom: src.maxZoom,
    tileUrlFunction: urlFn(shown),
    crossOrigin: isCorsHost(ctx.app, src.url) ? "anonymous" : undefined,
    attributions: cfg.attribution,
    transition: 0,
  });
  const layer = new TileLayer({ source });

  // Busy while tiles load; failures are expected (sparse grid) and are not reported.
  // Health only matters to a layer with fallbacks. Cancelled loads (tileFocus) arrive as errors too and
  // say nothing about the data.
  const pending = new Set<Tile>();
  const onStart = ({ tile }: TileSourceEvent) => {
    if (pending.size === 0) ctx.status({ level: "busy", text: `Loading ${title}…`, uid: inst.uid });
    pending.add(tile);
    ctx.health?.(inst.uid, "request");
  };
  const onEnd = ({ tile }: TileSourceEvent) => {
    if (pending.delete(tile) && pending.size === 0) ctx.clearStatus?.(inst.uid);
  };
  source.on("tileloadstart", onStart);
  const onLoad = (e: TileSourceEvent) => {
    if (pending.has(e.tile)) ctx.health?.(inst.uid, "ok");
    onEnd(e);
  };
  const onError = (e: TileSourceEvent) => {
    if (pending.has(e.tile) && !wasCancelled(e.tile)) ctx.health?.(inst.uid, "fail");
    onEnd(e);
  };
  source.on("tileloadend", onLoad);
  source.on("tileloaderror", onError);
  const unfocus = focusTiles(source, layer, ctx);

  return {
    layer,
    update(_inst, next) {
      if (sameWhen(next, shown)) return;
      shown = next;
      pending.clear();
      source.setTileUrlFunction(urlFn(next), whenText(next));
    },
    dispose() {
      source.un("tileloadstart", onStart);
      source.un("tileloadend", onLoad);
      source.un("tileloaderror", onError);
      unfocus();
      ctx.clearStatus?.(inst.uid);
      source.dispose();
    },
  };
};
