// "xyz-time": date/time addressed raster tiles (true colour, geostationary imagery, masks).
// Many services publish tiles only where there is data, so missing
// tiles (404) are normal: they stay blank and never raise a status error. OpenLayers reprojects
// EPSG:4326 tiles to the EPSG:3857 view. crossOrigin is set only for hosts marked CORS-enabled, because
// reprojection needs readable pixels but a crossOrigin request to a non-CORS host breaks the layer.
import TileLayer from "ol/layer/Tile";
import { get as getProjection } from "ol/proj";
import type { TileSourceEvent } from "ol/source/Tile";
import XYZ from "ol/source/XYZ";
import TileGrid from "ol/tilegrid/TileGrid";
import type Tile from "ol/Tile";
import { isCorsHost } from "../../core/config";
import type { LayerConfig, XyzTimeSource } from "../../core/types";
import { gridResolutions } from "../../time/template";
import { registerLayerFactory } from "../registry";
import { focusTiles, wasCancelled } from "../tileFocus";
import { slotFor, tileUrl, type Slot } from "./xyzTimeParams";

registerLayerFactory("xyz-time", (cfg: LayerConfig, inst, state, ctx) => {
  const src = cfg.source as XyzTimeSource;
  const title = cfg.shortTitle ?? cfg.title;
  const grid = src.grid;
  const tileGrid = grid
    ? new TileGrid({
        extent: grid.extent,
        origin: grid.origin,
        tileSize: src.tileSize,
        resolutions: gridResolutions(grid.extent[3] - grid.extent[1], src.tileSize, grid.levels),
      })
    : undefined;

  let slot: Slot = slotFor(src, inst, state);
  const keyed = (u: string) => (ctx.withKey ? ctx.withKey(cfg, u, inst.uid) : u);
  const urlFn = (s: Slot) => (tc: number[] | null) =>
    tc ? keyed(tileUrl(src, s, [tc[0] as number, tc[1] as number, tc[2] as number])) : undefined;

  const source = new XYZ({
    projection: getProjection(src.projection) ?? src.projection,
    ...(tileGrid ? { tileGrid } : { tileSize: src.tileSize }),
    minZoom: src.minZoom,
    maxZoom: src.maxZoom,
    tileUrlFunction: urlFn(slot),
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
    update(next, st) {
      const s = slotFor(src, next, st);
      if (s.date === slot.date && s.time === slot.time) return;
      slot = s;
      pending.clear();
      source.setTileUrlFunction(urlFn(s), `${s.date}T${s.time ?? ""}`);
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
});
