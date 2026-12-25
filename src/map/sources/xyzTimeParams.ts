// Pure helpers for "xyz-time" sources: the URL of a tile.
// No OpenLayers here, so the URL rules are unit-tested in Node.
import type { When, XyzTimeSource } from "../../core/types";
import { fillTileTokens, fillTimeTokens, gridResolutions } from "../../time/template";

/** Tile rows at grid level `z` (OpenLayers zoom): the root level is one tile tall. */
export function rowsAt(src: XyzTimeSource, z: number): number {
  const grid = src.grid;
  if (!grid) return 2 ** z;
  const height = grid.extent[3] - grid.extent[1];
  const res = gridResolutions(height, src.tileSize, z + 1)[z] as number;
  return Math.max(1, Math.round(height / (res * src.tileSize)));
}

/** URL of tile [z, x, y] (y counted from the top, as OpenLayers 10 does) for what the layer shows. */
export function tileUrl(src: XyzTimeSource, when: When, tile: [number, number, number]): string {
  const [z, x, y] = tile;
  const dated = fillTimeTokens(src.url, when);
  return fillTileTokens(dated, { z, x, y }, rowsAt(src, z), src.grid?.zoomOffset ?? 0);
}
