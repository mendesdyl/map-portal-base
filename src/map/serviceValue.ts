// The value at a point for layers drawn by a repainted service (see src/map/CLAUDE.md). No OpenLayers.
// GIBS has no feature info, so its tile is read and the colour map inverted: the answer is a class, shown
// as approximate.
import type { Answer } from "../core/answer";
import { isCorsHost } from "../core/config";
import type { GibsWmtsSource } from "../core/types";
import type { Colormaps } from "../services/gibsColormap";
import { gibsTileUrl, toLayerUnits } from "../services/serviceRequests";
import { covers, lastLevel, tileAt } from "../services/tiling";
import type { PointValue, ValueProvider } from "./identify";
import { asTile, fetchPixels, HttpError } from "./sources/readPixels";

export const gibsValue = (colormaps: Colormaps): ValueProvider => ({
  id: "gibs-value",
  gives: "value",
  applies: (cfg) => cfg.source.type === "gibs-wmts",
  async identify({ app, cfg, when, lonLat, signal, keyed }): Promise<Answer<PointValue>> {
    const src = cfg.source as GibsWmtsSource;
    if (!isCorsHost(app, src.url)) return { kind: "failed", reason: "the service does not share values" };
    const layerValue = (v: number | null) => (v === null ? null : toLayerUnits(v, src.units));
    if (!covers(src, lonLat)) return { kind: "none" }; // no tile there to ask for
    try {
      const at = tileAt(lonLat[0], lonLat[1], lastLevel(src), src);
      const [map, picture] = await Promise.all([
        colormaps(keyed(src.colormap)),
        fetchPixels(keyed(gibsTileUrl(src, when, at)), signal),
      ]);
      const img = asTile(picture, src);
      const k = (at.j * img.width + at.i) * 4;
      const [r = 0, g = 0, b = 0, alpha = 0] = img.data.subarray(k, k + 4);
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
