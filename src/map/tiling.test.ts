// The tile and pixel under a place, worked out without OpenLayers, against what OpenLayers draws there.
import { fromLonLat } from "ol/proj";
import XYZ from "ol/source/XYZ";
import { describe, expect, it } from "vitest";
import type { LonLat, Tiling } from "../core/types";
import { covers, lastLevel, rowsAt, tileAt, tileSizeOf } from "../services/tiling";
import { tiledAt, tilingOptions } from "./tiling";

const world: [number, number, number, number] = [-180, -90, 180, 90];
const HALF = 20037508.342789244;
const TILINGS: Record<string, Tiling> = {
  "Web Mercator, 256 px": {},
  "Web Mercator, 512 px": { tileSize: 512 },
  "degrees, the world in one tile": { projection: "EPSG:4326" },
  "degrees, one tile tall": {
    projection: "EPSG:4326",
    tileSize: 512,
    grid: { origin: [-180, 90], extent: world, levels: 8, zoomOffset: 1 },
  },
  "degrees, tiles of 288 degrees": {
    projection: "EPSG:4326",
    tileSize: 512,
    grid: { origin: [-180, 90], extent: world, levels: 9, zoomOffset: 0, resolution: 0.5625 },
  },
  "a region in metres": {
    grid: {
      origin: [-HALF, HALF],
      extent: [0, 0, HALF, HALF],
      levels: 6,
      zoomOffset: 0,
      resolution: 78271.517,
    },
  },
};
const PLACES: LonLat[] = [
  [0.01, 0.01],
  [10.5, 60.5],
  [100, 45],
  [179.99, 20],
  [33.3, 84.9],
];
const SOUTH_AND_WEST: LonLat[] = [
  [-179.99, -60.5],
  [-68, 23],
  [-0.01, -84.9],
];

describe.each(Object.entries(TILINGS))("%s", (name, t) => {
  const source = new XYZ(tilingOptions(t));
  const grid = source.getTileGrid()!;
  const places = name === "a region in metres" ? PLACES : [...PLACES, ...SOUTH_AND_WEST];

  it.each([0, 1, 3, 5])("has a place in the same pixel as the map, at level %d", (z) => {
    for (const [lon, lat] of places) {
      const at = tileAt(lon, lat, z, t);
      const place = fromLonLat([lon, lat], t.projection ?? "EPSG:3857");
      expect([at.z, at.x, at.y], `${lon}, ${lat}`).toEqual(grid.getTileCoordForCoordAndZ(place, z));
      const [left = 0, , , top = 0] = grid.getTileCoordExtent([at.z, at.x, at.y]);
      const resolution = grid.getResolution(z);
      expect([at.i, at.j]).toEqual([
        Math.floor((place[0]! - left) / resolution),
        Math.floor((top - place[1]!) / resolution),
      ]);
      expect(Math.max(at.i, at.j)).toBeLessThan(tileSizeOf(t));
      expect(covers(t, [lon, lat])).toBe(true);
    }
  });
});

describe("the edges", () => {
  const whole = TILINGS["degrees, tiles of 288 degrees"]!;
  it("has the far edges of the world in the last pixel", () => {
    // 640 by 320 px at the first level: two columns, of which the second is a quarter full.
    expect(tileAt(179.9999, -90, 0, whole)).toEqual({ z: 0, x: 1, y: 0, i: 127, j: 319 });
    expect(tileAt(180, 90, 0, whole)).toEqual({ z: 0, x: 0, y: 0, i: 0, j: 0 }); // 180 is where the world starts
  });
  it("has no tile where the grid or the world of its projection ends", () => {
    expect(covers(whole, [0, 89])).toBe(true);
    expect(covers({}, [0, 85])).toBe(true);
    expect(covers({}, [0, 86])).toBe(false);
    expect(covers(TILINGS["a region in metres"]!, [-1, 10])).toBe(false);
    expect(covers(TILINGS["a region in metres"]!, [370, 10])).toBe(true);
  });
  it("counts the rows of a level, whole tiles or not", () => {
    // 180 degrees in tiles of 288, 144, 72 and 36.
    expect([0, 1, 2, 3].map((z) => rowsAt(whole, z))).toEqual([1, 2, 3, 5]);
    expect([0, 1, 2].map((z) => rowsAt(TILINGS["degrees, one tile tall"]!, z))).toEqual([1, 2, 4]);
    expect(rowsAt({}, 3)).toBe(8);
    // Without a grid the world is one tile wide, and in degrees half as high: as many rows as the map counts.
    const degrees: Tiling = { projection: "EPSG:4326" };
    const onMap = new XYZ(tilingOptions(degrees)).getTileGrid()!;
    expect([0, 1, 3].map((z) => rowsAt(degrees, z))).toEqual([1, 1, 4]);
    expect(onMap.getFullTileRange(3)!.getHeight()).toBe(4);
  });
  it("goes by the grid for the deepest level", () => {
    expect(lastLevel({ ...whole, maxZoom: 3 })).toBe(8);
    expect(lastLevel({ maxZoom: 3 })).toBe(3);
  });
});

it("starts at the first level whose tiles go around the world", () => {
  const first = (name: string) => tilingOptions(TILINGS[name]!).tileGrid!.getMinZoom();
  expect(first("degrees, tiles of 288 degrees")).toBe(2); // 288 and 144 degrees do not, 72 do
  expect(first("degrees, one tile tall")).toBe(0);
  expect(first("a region in metres")).toBe(0);
});

it("the address of a tile has the service's own number for its level", () => {
  const url = "https://t.test/{z}/{y}/{x}.png";
  const ask = (t: Tiling, tile: [number, number, number]) => {
    const source = new XYZ(tiledAt(url, t));
    return source.getTileUrlFunction()(tile, 1, source.getProjection()!);
  };
  expect(ask({}, [2, 3, 1])).toBe("https://t.test/2/1/3.png");
  expect(ask(TILINGS["degrees, one tile tall"]!, [2, 3, 1])).toBe("https://t.test/3/1/3.png");
});
