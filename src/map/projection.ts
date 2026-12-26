// The projection the map is drawn in: the one place that hands it out. Whatever puts something on the map or reads a
// place from it takes it from here, or from `map.getView().getProjection()` when it has only the map.
import { fromLonLat, get as getProjection, toLonLat } from "ol/proj";
import type Projection from "ol/proj/Projection";
import { projectionOf } from "../core/projection";
import type { AppConfig } from "../core/types";

/** What app.json `map.projection` says. For `fromLonLat(place, viewProjection(ctx.app))`, reading features and so on. */
export function viewProjection(app: Pick<AppConfig, "map">): Projection {
  const code = projectionOf(app);
  const projection = getProjection(code);
  if (!projection) throw new Error(`app.json map.projection: the map cannot be drawn in ${code}`);
  return projection;
}

/** Metres on the ground of a degree of latitude, on the sphere that both projections are made with. */
const DEGREE = (Math.PI * 6378137) / 180;

/** Metres on the ground of one unit of the projection at the equator: 1 in Web Mercator, 111319 for a degree. */
export const metresPerUnit = (projection: Projection): number => projection.getMetersPerUnit() ?? 1;

/**
 * Width and height on the ground, in metres, of one pixel at a latitude. In Web Mercator it stays a square that
 * shrinks towards the poles; in degrees only its width does. `resolution` is in metres per pixel at the equator.
 */
export function groundPixel(
  projection: Projection,
  resolution: number,
  lat: number,
): [width: number, height: number] {
  const [, y = 0] = fromLonLat([0, lat], projection);
  // How much latitude one metre on the map is worth here.
  const [, next = 0] = toLonLat([0, y + 1 / metresPerUnit(projection)], projection);
  return [resolution * Math.cos((lat * Math.PI) / 180), resolution * (next - lat) * DEGREE];
}
