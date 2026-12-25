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
      const [r = 0, g = 0, b = 0, alpha = 0] = img.data.subarray(k, k + 4);
      if (at.i >= img.width || at.j >= img.height) throw new Error("not a map tile");
      const c = alpha < 128 ? null : map.classOf(r, g, b);
      // Some other picture, or another colour map: that says nothing about the place.
      if (alpha >= 128 && !c && !map.noValue(r, g, b))
        throw new Error("a colour that its colour map does not have");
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
