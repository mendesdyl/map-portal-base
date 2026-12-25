// The value at a point for layers drawn by a repainted service (see src/map/CLAUDE.md). No OpenLayers.
// GIBS has no feature info, so its tile is read and the colour map inverted: the answer is a class, shown
// as approximate.
import type { Answer } from "../core/answer";
import { isCorsHost } from "../core/config";
import type { GibsWmtsSource } from "../core/types";
import type { Colormaps } from "../services/gibsColormap";
import { gibsTileUrl, serviceSlot, tileAt, toLayerUnits } from "../services/serviceRequests";
import type { PointValue, ValueProvider } from "./identify";
import { fetchPixels, HttpError } from "./sources/readPixels";

export const gibsValue = (colormaps: Colormaps): ValueProvider => ({
  id: "gibs-value",
  gives: "value",
  applies: (cfg) => cfg.source.type === "gibs-wmts",
  async identify({ app, cfg, inst, state, lonLat, signal, keyed }): Promise<Answer<PointValue>> {
    const src = cfg.source as GibsWmtsSource;
    if (!isCorsHost(app, src.url)) return { kind: "failed", reason: "the service does not share values" };
    const slot = serviceSlot(src.time, inst, state);
    const layerValue = (v: number | null) => (v === null ? null : toLayerUnits(v, src.units));
    try {
      const at = tileAt(lonLat[0], lonLat[1], src.maxZoom);
      const [map, img] = await Promise.all([
        colormaps(keyed(src.colormap)),
        fetchPixels(keyed(gibsTileUrl(src, slot, at)), signal),
      ]);
      const k = (at.j * img.width + at.i) * 4;
      const d = img.data;
      const c = (d[k + 3] ?? 0) < 128 ? null : map.classOf(d[k] ?? 0, d[k + 1] ?? 0, d[k + 2] ?? 0);
      const value = c && layerValue(c.value);
      if (!c || value === null) return { kind: "none" };
      return { kind: "ok", items: [{ value, interval: [layerValue(c.lo), layerValue(c.hi)] }] };
    } catch (e) {
      // A missing tile is "no data", as it is on the map.
      if (e instanceof HttpError && e.status === 404) return { kind: "none" };
      throw e;
    }
  },
});
