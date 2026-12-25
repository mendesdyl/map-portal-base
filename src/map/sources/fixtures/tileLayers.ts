// Tile layers on the grids the demo config does not use: a plain latitude/longitude pyramid of 512 px tiles, a
// ten-minute one whose levels start at 1 and whose rows count from the south, and one without a date.
import type { LayerConfig, XyzTimeSource } from "../../../core/types";

const grid = (levels: number, zoomOffset: number): XyzTimeSource["grid"] => ({
  origin: [-180, 90],
  extent: [-180, -90, 180, 90],
  levels,
  zoomOffset,
});

const layer = (id: string, source: Partial<XyzTimeSource> & { url: string }): LayerConfig => ({
  id,
  title: id,
  group: "imagery",
  kind: "imagery",
  status: "active",
  source: {
    type: "xyz-time",
    projection: "EPSG:4326",
    tileSize: 512,
    minZoom: 0,
    maxZoom: 7,
    grid: grid(8, 0),
    ...source,
  },
});

/** On a host app.json marks as CORS. */
export const DAILY = layer("daily", {
  url: "https://gibs.earthdata.nasa.gov/daily/{YYYY}/{YYYYMMDD}/{z}/{y}_{x}.png",
  time: { step: "P1D" },
});
/** On a host app.json does not know. */
export const TEN_MINUTES = layer("ten-minutes", {
  url: "https://closed.example/disk/{YYYY}{DOY}{HH}{mm}/{z}/{x}/{-y}.png",
  tileSize: 256,
  maxZoom: 6,
  grid: grid(7, 1),
  time: { step: "PT10M", lagMinutes: 60 },
});
export const UNDATED = layer("undated", {
  url: "https://gibs.earthdata.nasa.gov/mask/{z}/{y}_{x}.png",
  tileSize: 1350,
});
export const TILE_LAYERS = [DAILY, TEN_MINUTES, UNDATED];
