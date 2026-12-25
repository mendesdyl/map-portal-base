// The value at a point for layers drawn by a repainted service (see src/map/CLAUDE.md). No OpenLayers.
// GIBS has no feature info, so its tile is read and the colour map inverted: the answer is a class, shown
// as approximate. Copernicus Marine and ERDDAP answer with the number itself. All three are CORS hosts.
import { isCorsHost } from "../core/config";
import type {
  AppConfig,
  AppState,
  CmemsWmtsSource,
  ErddapImageSource,
  GibsWmtsSource,
  LayerConfig,
  LayerInstance,
  ScaleType,
} from "../core/types";
import { loadColormap } from "../services/gibsColormap";
import {
  cmemsStyle,
  cmemsUrl,
  erddapValueUrl,
  gibsTileUrl,
  parseCmemsValue,
  parseErddapValue,
  rampRange,
  serviceSlot,
  tileAt,
  toLayerUnits,
} from "../services/serviceRequests";
import { fetchPixels, HttpError } from "./sources/readPixels";

type ServiceSource = GibsWmtsSource | CmemsWmtsSource | ErddapImageSource;
export type ServiceCfg = LayerConfig & { source: ServiceSource };

export function isServiceDrawn(cfg: LayerConfig): cfg is ServiceCfg {
  const t = cfg.source.type;
  return t === "gibs-wmts" || t === "cmems-wmts" || t === "erddap-image";
}

export interface ServiceValue {
  /** In the layer's units; null = no data at this point. */
  value: number | null;
  /** The class the value stands for, when the service only has colours (GIBS). */
  interval?: [number | null, number | null];
}

export async function fetchServiceValue(
  app: AppConfig,
  cfg: ServiceCfg,
  inst: Pick<LayerInstance, "date">,
  state: Pick<AppState, "date" | "time">,
  lon: number,
  lat: number,
  signal: AbortSignal,
  /** Adds the user's key to a request URL, for a service that needs one. */
  keyed: (url: string) => string = (u) => u,
): Promise<ServiceValue> {
  const src = cfg.source;
  if (!isCorsHost(app, "base" in src ? src.base : src.url)) throw new Error("host does not share values");
  const slot = serviceSlot(src.time, inst, state);
  const layerValue = (v: number | null) => (v === null ? null : toLayerUnits(v, src.units));
  try {
    if (src.type === "gibs-wmts") {
      const at = tileAt(lon, lat, src.maxZoom);
      const [map, img] = await Promise.all([
        loadColormap(keyed(src.colormap)),
        fetchPixels(keyed(gibsTileUrl(src, slot, at)), signal),
      ]);
      const k = (at.j * img.width + at.i) * 4;
      const d = img.data;
      const c = (d[k + 3] ?? 0) < 128 ? null : map.classOf(d[k] ?? 0, d[k + 1] ?? 0, d[k + 2] ?? 0);
      if (!c) return { value: null };
      return { value: layerValue(c.value), interval: [layerValue(c.lo), layerValue(c.hi)] };
    }
    const json = async (url: string): Promise<unknown> => {
      const res = await fetch(keyed(url), { signal });
      if (!res.ok) throw new HttpError(res.status, "");
      return res.json();
    };
    if (src.type === "cmems-wmts") {
      const at = tileAt(lon, lat, src.maxZoom);
      // The style only matters for the picture, but the service wants one.
      const range: [number, number] = [cfg.style?.min ?? 0, cfg.style?.max ?? 1];
      const scale: ScaleType = "linear";
      const style = cmemsStyle(src, rampRange(range, scale, src.units));
      return { value: layerValue(parseCmemsValue(await json(cmemsUrl(src, slot, at, style, at)))) };
    }
    return {
      value: layerValue(parseErddapValue(await json(erddapValueUrl(src, slot, lon, lat)), src.variable)),
    };
  } catch (e) {
    // A missing tile or cell is "no data", as it is on the map.
    if (e instanceof HttpError && e.status === 404) return { value: null };
    throw e;
  }
}
