// "gibs-wmts": NASA GIBS tiles, already coloured with a published colour map that we invert to get values
// back, then paint in the layer's own colours. The request never depends on the style.
import type { GibsWmtsSource } from "../../core/types";
import type { Colormaps } from "../../services/gibsColormap";
import { gibsTileUrl, toLayerUnits } from "../../services/serviceRequests";
import { lastLevel } from "../../services/tiling";
import type { LayerFactory } from "../registry";
import { asTile, fetchPixels } from "./readPixels";
import { repaintedLayer } from "./repaintedTiles";

export const gibsLayer =
  (colormaps: Colormaps): LayerFactory =>
  (cfg, inst, when, ctx) => {
    const src = cfg.source as GibsWmtsSource;
    return repaintedLayer(cfg, inst, when, ctx, {
      maxZoom: lastLevel(src),
      tiling: src,
      hostUrl: src.url,
      async request(tile, shown, _style, keyed) {
        const map = await colormaps(keyed(src.colormap));
        const url = gibsTileUrl(src, shown, tile);
        return {
          url,
          decode: (r, g, b) => toLayerUnits(map.classOf(r, g, b)?.value ?? NaN, src.units),
          load: async (signal) => asTile(await fetchPixels(keyed(url), signal), src).data,
        };
      },
    });
  };
