import { fromLonLat, toLonLat } from "ol/proj";
import { getDistance } from "ol/sphere";
import { describe, expect, it } from "vitest";
import { toFlat, worldOf } from "../core/projection";
import type { LonLat, ProjectionCode } from "../core/types";
import { groundPixel, metresPerUnit, viewProjection } from "./projection";

const BOTH: ProjectionCode[] = ["EPSG:3857", "EPSG:4326"];
const RADIUS = 6378137;
const degrees = (n: number) => (n * 180) / Math.PI / RADIUS;

describe("viewProjection", () => {
  it("is Web Mercator unless app.json names another", () => {
    expect(viewProjection({}).getCode()).toBe("EPSG:3857");
    expect(viewProjection({ map: {} }).getCode()).toBe("EPSG:3857");
    expect(viewProjection({ map: { projection: "EPSG:4326" } }).getCode()).toBe("EPSG:4326");
    expect(() => viewProjection({ map: { projection: "EPSG:1" as ProjectionCode } })).toThrow(
      "the map cannot be drawn in EPSG:1",
    );
  });

  it("has zoom levels of the same width at the equator: 256 px for the world at 0", () => {
    for (const projection of BOTH.map((code) => viewProjection({ map: { projection: code } }))) {
      const [left = 0, , right = 0] = projection.getExtent();
      expect(((right - left) / 256) * metresPerUnit(projection)).toBeCloseTo(156543.0339, 3);
    }
  });
});

describe.each(BOTH)("%s", (code) => {
  const projection = viewProjection({ map: { projection: code } });

  it("lies where OpenLayers has it, also for the code that does without", () => {
    const world = worldOf(code);
    projection.getExtent().forEach((v, i) => expect(world.extent[i]).toBeCloseTo(v, 6));
    for (const place of [
      [0, 0],
      [-180, 85],
      [179.99, -85],
      [10.5, 60.25],
      [-68, 23],
    ] as LonLat[]) {
      const flat = toFlat(code, place);
      fromLonLat(place, projection).forEach((v, i) => expect(flat[i]).toBeCloseTo(v, 5));
      expect(world.latOf(flat[1])).toBeCloseTo(place[1], 9);
      expect(world.latOf(flat[1])).toBeCloseTo(toLonLat(flat, projection)[1]!, 9);
    }
    expect(toFlat(code, [0, 90])[1]).toBeCloseTo(world.extent[3], 0);
  });

  it.each([0, 30, -30, 60, -60, 80])("knows the ground under a pixel at latitude %d", (lat) => {
    const resolution = 1000; // metres per pixel at the equator
    const [width, height] = groundPixel(projection, resolution, lat);
    const [x = 0, y = 0] = fromLonLat([10, lat], projection);
    const step = resolution / metresPerUnit(projection) / 100;
    const measured = (dx: number, dy: number) =>
      100 *
      getDistance(
        toLonLat([x - (dx * step) / 2, y - (dy * step) / 2], projection),
        toLonLat([x + (dx * step) / 2, y + (dy * step) / 2], projection),
        RADIUS,
      );
    expect(width).toBeCloseTo(measured(1, 0), 1);
    expect(height).toBeCloseTo(measured(0, 1), 1);
  });
});

it("a pixel stays a square in Web Mercator, and gets as narrow as the parallels in degrees", () => {
  const at60 = (projection: ProjectionCode) => groundPixel(viewProjection({ map: { projection } }), 1000, 60);
  expect(at60("EPSG:3857").map(Math.round)).toEqual([500, 500]);
  expect(at60("EPSG:4326").map(Math.round)).toEqual([500, 1000]);
  expect(degrees(at60("EPSG:4326")[1])).toBeCloseTo(1000 / 111319.49, 6);
});
