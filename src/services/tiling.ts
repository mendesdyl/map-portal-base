// How a service cuts its map into tiles, pure: the size of a pixel, the rows, and the tile under a point. The same
// rules as OpenLayers, which draws the tiles (src/map/tiling.ts), so a value is read where it is drawn.
import { wrapLon } from "../core/format";
import { toFlat, worldOf } from "../core/projection";
import type { LonLat, Tiling } from "../core/types";
import { gridResolutions } from "../time/template";

export interface TileCoord {
  z: number;
  x: number;
  y: number;
}

export const tileSizeOf = (t: Tiling): number => t.tileSize ?? 256;

/** Units of the projection (metres or degrees) per pixel, for `levels` levels from the first. */
export function resolutionsOf(t: Tiling, levels: number): number[] {
  const { grid, projection = "EPSG:3857" } = t;
  const size = tileSizeOf(t);
  // Without a grid the world is one tile wide, as OpenLayers has it.
  const [left, , right] = worldOf(projection).extent;
  if (!grid) return gridResolutions(right - left, size, levels);
  const height = grid.extent[3] - grid.extent[1];
  return gridResolutions(grid.resolution ? grid.resolution * size : height, size, levels);
}

/** Rows of tiles at level `z`, for an address that counts them from the south. */
export function rowsAt(t: Tiling, z: number): number {
  const { grid } = t;
  if (!grid) {
    const [left, bottom, right, top] = worldOf(t.projection ?? "EPSG:3857").extent;
    return Math.max(1, Math.ceil(((top - bottom) / (right - left)) * 2 ** z));
  }
  const rows = (grid.extent[3] - grid.extent[1]) / ((resolutionsOf(t, z + 1)[z] as number) * tileSizeOf(t));
  return Math.max(1, Math.ceil(Number(rows.toFixed(6))));
}

/** The deepest level that there are tiles of. With a grid it is the grid that counts. */
export const lastLevel = (t: Tiling & { maxZoom: number }): number =>
  t.grid ? t.grid.levels - 1 : t.maxZoom;

/** Whether there are tiles for a place at all. */
export function covers(t: Tiling, [lon, lat]: LonLat): boolean {
  const { projection = "EPSG:3857", grid } = t;
  const world = worldOf(projection);
  if (Math.abs(lat) > world.maxLat) return false;
  if (!grid) return true;
  const [x, y] = toFlat(projection, [wrapLon(lon), lat]);
  const [left, bottom, right, top] = grid.extent;
  return x >= left && x <= right && y >= bottom && y <= top;
}

/** The tile that holds a point, and the pixel inside it. */
export function tileAt(
  lon: number,
  lat: number,
  z: number,
  t: Tiling = {},
): TileCoord & { i: number; j: number } {
  const { projection = "EPSG:3857", grid } = t;
  const size = tileSizeOf(t);
  const [left, bottom, right, top] = grid?.extent ?? worldOf(projection).extent;
  const [x0, y0] = grid?.origin ?? [left, top];
  const resolution = resolutionsOf(t, z + 1)[z] as number;
  const [x, y] = toFlat(projection, [wrapLon(lon), lat]);
  // A place on the far edge belongs to the last pixel.
  const pixel = (from: number, length: number) =>
    Math.max(0, Math.min(Math.round(length / resolution) - 1, Math.floor(from / resolution)));
  const px = pixel(x - x0, right - x0);
  const py = pixel(y0 - y, y0 - bottom);
  return { z, x: Math.floor(px / size), y: Math.floor(py / size), i: px % size, j: py % size };
}
