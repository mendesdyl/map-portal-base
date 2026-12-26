import { describe, expect, it } from "vitest";
import type { Extent4326, LonLat, ProjectionCode } from "../core/types";
import { arcgisQueryUrl } from "../services/featurePopup";
import { clickArea } from "./arcgisQuery";
import { viewProjection } from "./projection";

const PX = 8;
const RESOLUTION = 1000; // metres per pixel at the equator
const area = (projection: ProjectionCode, place: LonLat) =>
  clickArea(viewProjection({ map: { projection } }), place, RESOLUTION, PX);
/** Half the width and height of a box, in pixels of the map. */
const reach = ([w, s, e, n]: Extent4326) => [e - w, n - s].map((d) => (d * 111319.49) / 2 / RESOLUTION);

describe("what is near a click", () => {
  it.each([
    [0, 8000],
    [30, 6928],
    [60, 4000],
    [-60, 4000],
    [80, 1389],
  ])("is a distance in Web Mercator, less towards the poles (at %d: %d m)", (lat, metres) => {
    expect(area("EPSG:3857", [10, lat])).toBe(metres);
  });

  it("is the same distance at the equator in degrees", () => {
    expect(area("EPSG:4326", [10, 0])).toBe(8000);
  });

  it.each([30, 60, -60, 80])("reaches as far to every side in degrees at %d", (lat) => {
    const box = area("EPSG:4326", [10, lat]) as Extent4326;
    reach(box).forEach((px) => expect(px).toBeCloseTo(PX, 3));
    expect([(box[0] + box[2]) / 2, (box[1] + box[3]) / 2].map((v) => Math.round(v))).toEqual([10, lat]);
  });
});

describe("the question about a box", () => {
  const ask = (near: number | Extent4326) =>
    new URL(arcgisQueryUrl("https://h.test/MapServer", 3, [10, 60], near, 5)).searchParams;
  const rings = (near: Extent4326) => {
    const p = ask(near);
    expect([p.get("geometryType"), p.get("distance"), p.get("units")]).toEqual([
      "esriGeometryPolygon",
      null,
      null,
    ]);
    return (JSON.parse(p.get("geometry")!) as { rings: number[][][] }).rings;
  };
  const box = (w: number, s: number, e: number, n: number) => [
    [w, s],
    [w, n],
    [e, n],
    [e, s],
    [w, s],
  ];

  it("gives its corners, clockwise as the service wants them", () => {
    expect(rings([9, 59, 11, 61])).toEqual([box(9, 59, 11, 61)]);
  });
  it("gives a box for each side of the date line, and nothing beyond a pole", () => {
    expect(rings([179, 10, 181, 12])).toEqual([box(179, 10, 180, 12), box(-180, 10, -179, 12)]);
    expect(rings([-181, 10, -179, 12])).toEqual([box(179, 10, 180, 12), box(-180, 10, -179, 12)]);
    expect(rings([0, 88, 4, 92])).toEqual([box(0, 88, 4, 90)]);
    expect(rings([-300, -5, 300, 5])).toEqual([box(-180, -5, 180, 5)]);
  });
});
