// Tiles as a source of OpenLayers cuts them: the config's words (Tiling in core/types.ts) in its options.
// The same rules without OpenLayers, for reading a value from a tile, are in services/tiling.ts.
import type { Options } from "ol/source/XYZ";
import TileGrid from "ol/tilegrid/TileGrid";
import { worldOf } from "../core/projection";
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
  const resolutions = resolutionsOf(t, levels);
  const minZoom = firstAround(t, extent, resolutions);
  return { projection, tileGrid: new TileGrid({ extent, origin, tileSize, resolutions, minZoom }) };
}

/**
 * The first level whose tiles go around the world a whole number of times. Beside the date line OpenLayers takes
 * tiles from the other side of the world, and gets the wrong ones where they do not. A grid that is not as wide as
 * the world has nothing on the other side, and starts at its first level.
 */
function firstAround(t: Tiling, extent: number[], resolutions: number[]): number {
  const [left, , right] = worldOf(t.projection ?? "EPSG:3857").extent;
  const [west = 0, , east = 0] = extent;
  if (east - west < (right - left) * 0.999999) return 0;
  const level = resolutions.findIndex((resolution) => {
    const around = (right - left) / (resolution * tileSizeOf(t));
    return Math.abs(around - Math.round(around)) < 1e-6 * around;
  });
  return Math.max(0, level);
}
