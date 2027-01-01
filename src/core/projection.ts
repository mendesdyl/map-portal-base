// What the code that does without OpenLayers must know of a map projection: how its flat world lies, in its own
// units (metres or degrees). The map asks OpenLayers (src/map/projection.ts); a test holds the two together.
import type { AppConfig, LonLat, ProjectionCode } from "./types";

interface FlatWorld {
  /** Left, bottom, right, top. */
  extent: readonly [number, number, number, number];
  /** The latitude where the world ends, and with it the map. */
  maxLat: number;
  yOf(lat: number): number;
  latOf(y: number): number;
}

const RADIUS = 6378137;
const HALF = Math.PI * RADIUS;
const RAD = Math.PI / 180;

const WORLDS: Readonly<Record<ProjectionCode, FlatWorld>> = {
  "EPSG:3857": {
    extent: [-HALF, -HALF, HALF, HALF],
    maxLat: 85.05112878,
    yOf: (lat) => RADIUS * Math.asinh(Math.tan(lat * RAD)),
    latOf: (y) => Math.atan(Math.sinh(y / RADIUS)) / RAD,
  },
  "EPSG:4326": { extent: [-180, -90, 180, 90], maxLat: 90, yOf: (lat) => lat, latOf: (y) => y },
};

/** The projection that a portal draws in: app.json `map.projection`. */
export const projectionOf = (app: Pick<AppConfig, "map">): ProjectionCode =>
  app.map?.projection ?? "EPSG:3857";

export const worldOf = (code: ProjectionCode): FlatWorld => WORLDS[code];

/** Where a place lies, in the units of the projection. A latitude beyond its world counts as its edge. */
export function toFlat(code: ProjectionCode, [lon, lat]: LonLat): [x: number, y: number] {
  const { extent, maxLat, yOf } = WORLDS[code];
  return [(lon / 180) * extent[2], yOf(Math.max(-maxLat, Math.min(maxLat, lat)))];
}
