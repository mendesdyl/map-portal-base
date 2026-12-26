// Pure helpers for "xyz-time" sources: the URL of a tile.
// No OpenLayers here, so the URL rules are unit-tested in Node.
import type { When, XyzTimeSource } from "../../core/types";
import { rowsAt } from "../../services/tiling";
import { fillTileTokens, fillTimeTokens } from "../../time/template";

export { rowsAt };

/** URL of tile [z, x, y] (y counted from the top, as OpenLayers 10 does) for what the layer shows. */
export function tileUrl(src: XyzTimeSource, when: When, tile: [number, number, number]): string {
  const [z, x, y] = tile;
  const dated = fillTimeTokens(src.url, when);
  return fillTileTokens(dated, { z, x, y }, rowsAt(src, z), src.grid?.zoomOffset ?? 0);
}
