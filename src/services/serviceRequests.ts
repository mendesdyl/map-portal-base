// Requests to the service whose pixels we repaint (GIBS), pure: addresses and units. Its tiles are in tiling.ts.
import type { GibsWmtsSource, ValueUnits, When } from "../core/types";
import { fillTileTokens, fillTimeTokens } from "../time/template";
import { rowsAt, type TileCoord } from "./tiling";

export { tileAt, type TileCoord } from "./tiling";

export const toLayerUnits = (v: number, u: ValueUnits | undefined): number =>
  v * (u?.scale ?? 1) + (u?.offset ?? 0);

export function gibsTileUrl(src: GibsWmtsSource, when: When, tile: TileCoord): string {
  return fillTileTokens(fillTimeTokens(src.url, when), tile, rowsAt(src, tile.z), src.grid?.zoomOffset);
}
