// Pure rules for tile priority (no OpenLayers, no DOM): which in-flight tiles are still worth their
// connection, and which held tile starts next. Used by tileFocus.ts.

export type Box = [number, number, number, number];

/**
 * Width of the Web Mercator world in metres: tiles and views may sit on neighbouring world copies. A map in another
 * projection says its own (`FocusView.world`).
 */
export const WORLD_WIDTH = 40075016.68557849;

export interface TileInfo {
  key: string;
  z: number;
  extent: Box;
}

export interface FocusView {
  /** Keys OpenLayers wants for the current frame (visible tiles, plus the animation target's). */
  wanted: Readonly<Record<string, boolean>>;
  /** Tile zoom of the current frame. */
  z: number;
  extent: Box;
  center: [number, number];
  /** Set while the view animates: where it is going. */
  target: { z: number; extent: Box } | null;
  /** The user is dragging or pinching. */
  interacting: boolean;
  /** Width of the world in the units of the map. */
  world?: number;
}

/** True when two boxes overlap by more than an edge, on any world copy. */
export function overlaps(a: Box, b: Box, world = WORLD_WIDTH): boolean {
  if (a[3] <= b[1] || a[1] >= b[3]) return false;
  const copy = Math.round((b[0] + b[2] - a[0] - a[2]) / 2 / world);
  return [copy - 1, copy, copy + 1].some((k) => {
    const dx = k * world;
    return a[2] + dx > b[0] && a[0] + dx < b[2];
  });
}

/**
 * Should this tile's request go on?
 * - While animating, only tiles of the zoom level and area the view is heading to.
 * - Otherwise what the current frame wants; while dragging, also same-zoom tiles within a quarter of
 *   the view beyond its edge, so a small back-and-forth does not restart requests.
 */
export function isUseful(tile: TileInfo, view: FocusView): boolean {
  if (view.target) return tile.z === view.target.z && overlaps(tile.extent, view.target.extent, view.world);
  if (view.wanted[tile.key]) return true;
  if (!view.interacting || tile.z !== view.z) return false;
  const [x0, y0, x1, y1] = view.extent;
  const mx = (x1 - x0) / 4;
  const my = (y1 - y0) / 4;
  return overlaps(tile.extent, [x0 - mx, y0 - my, x1 + mx, y1 + my], view.world);
}

/** Distance from a tile's centre to the view centre, across the date line where that is shorter. */
export function distanceToCentre(extent: Box, center: [number, number], world = WORLD_WIDTH): number {
  let dx = Math.abs((extent[0] + extent[2]) / 2 - center[0]) % world;
  if (dx > world / 2) dx = world - dx;
  return Math.hypot(dx, (extent[1] + extent[3]) / 2 - center[1]);
}
