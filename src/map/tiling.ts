// Tiles as a source of OpenLayers cuts them: the config's words (Tiling in core/types.ts) in its options.
// The same rules without OpenLayers, for reading a value from a tile, are in services/tiling.ts.
import type { Options } from "ol/source/XYZ";
import TileGrid from "ol/tilegrid/TileGrid";
import type { Tiling } from "../core/types";
import { resolutionsOf, rowsAt, tileSizeOf } from "../services/tiling";
import { fillTileTokens } from "../time/template";

/** A source for the tiles at `url`, an address without time tokens. */
export function tiledAt(url: string, t: Tiling): Options {
  // OpenLayers fills in {z}, {x} and {y} itself, but it counts the levels of a grid from 0.
  if (!t.grid) return { ...tilingOptions(t), url };
  const { zoomOffset } = t.grid;
  return {
    ...tilingOptions(t),
    tileUrlFunction: ([z = 0, x = 0, y = 0]) => fillTileTokens(url, { z, x, y }, rowsAt(t, z), zoomOffset),
  };
}

export function tilingOptions(t: Tiling): Pick<Options, "projection" | "tileGrid" | "tileSize"> {
  const { projection = "EPSG:3857", grid } = t;
  const tileSize = tileSizeOf(t);
  if (!grid) return { projection, tileSize };
  const { extent, origin, levels } = grid;
  return {
    projection,
    tileGrid: new TileGrid({ extent, origin, tileSize, resolutions: resolutionsOf(t, levels) }),
  };
}
