import { describe, expect, it } from "vitest";
import type OlMap from "ol/Map";
import Feature from "ol/Feature";
import { LineString, Point, Polygon, type Geometry } from "ol/geom";
import VectorLayer from "ol/layer/Vector";
import VectorSource from "ol/source/Vector";
import { Fill, Stroke, Style } from "ol/style";
import { viewProjection } from "./projection";
import { featureHitsAt, featuresNear, HIT_TOLERANCE_PX, MAX_HITS_PER_LAYER } from "./featureHits";

type Props = Record<string, unknown>;
const feature = (id: string | number | undefined, props: Props) => ({
  getId: () => id,
  getProperties: () => ({ geometry: {}, ...props }),
});
const layer = (props: Props, z = 0, visible = true) => ({
  get: (k: string) => props[k],
  getZIndex: () => z,
  getVisible: () => visible,
});

/** A map whose forEachFeatureAtPixel walks `hits` (feature, layer) pairs through the real layerFilter. */
function fakeMap(hits: Array<[ReturnType<typeof feature>, ReturnType<typeof layer>]>): OlMap {
  return {
    forEachFeatureAtPixel(
      _px: number[],
      cb: (f: unknown, l: unknown) => unknown,
      opts: { layerFilter: (l: unknown) => boolean },
    ) {
      for (const [f, l] of hits) if (opts.layerFilter(l)) cb(f, l);
    },
  } as unknown as OlMap;
}

describe("featureHitsAt", () => {
  const all = () => true;
  it("groups features by layer uid, topmost layer first, with no props geometry", () => {
    const low = layer({ uid: "a" }, 100);
    const high = layer({ uid: "b" }, 102);
    const map = fakeMap([
      [feature("1", { name: "x" }), low],
      [feature(undefined, { name: "y" }), high],
      [feature("2", { name: "z" }), low],
    ]);
    expect(featureHitsAt(map, [1, 2], all)).toEqual([
      { uid: "b", features: [{ id: null, props: { name: "y" }, olGeometry: null }] },
      {
        uid: "a",
        features: [
          { id: "1", props: { name: "x" }, olGeometry: null },
          { id: "2", props: { name: "z" }, olGeometry: null },
        ],
      },
    ]);
  });
  it("carries the OL geometry of a real feature next to its plain data", () => {
    const geom = new Point([1, 2]);
    const f = new Feature({ geometry: geom, name: "p" });
    f.setId("7");
    const map = fakeMap([[f as unknown as ReturnType<typeof feature>, layer({ uid: "a" }, 1)]]);
    const hit = featureHitsAt(map, [0, 0], all)[0]?.features[0];
    expect(hit).toEqual({ id: "7", props: { name: "p" }, olGeometry: geom });
  });
  it("skips hidden layers, layers without a uid, user layers and disabled ones", () => {
    const map = fakeMap([
      [feature("1", {}), layer({ uid: "hidden" }, 1, false)],
      [feature("2", {}), layer({}, 2)],
      [feature("3", {}), layer({ uid: "mine", claimsClicks: true }, 3)],
      [feature("5", {}), layer({ uid: "off" }, 5)],
      [feature("6", {}), layer({ uid: "ok" }, 6)],
    ]);
    expect(featureHitsAt(map, [0, 0], (uid) => uid !== "off").map((h) => h.uid)).toEqual(["ok"]);
  });
  it("counts a feature once and caps the list per layer", () => {
    const l = layer({ uid: "a" });
    const f = feature("1", {});
    const many = Array.from(
      { length: MAX_HITS_PER_LAYER + 10 },
      (_, i) => [feature(i, {}), l] as [ReturnType<typeof feature>, ReturnType<typeof layer>],
    );
    const out = featureHitsAt(fakeMap([[f, l], [f, l], ...many]), [0, 0], all);
    expect(out[0]?.features).toHaveLength(MAX_HITS_PER_LAYER);
    expect(out[0]?.features.filter((x) => x.id === "1")).toHaveLength(2); // the id-1 duplicate from `many` is a different object
  });
});

describe("featuresNear", () => {
  const RESOLUTION = 100;
  const REACH = HIT_TOLERANCE_PX * RESOLUTION;
  const HALF_WORLD = Math.PI * 6378137;
  const outline = new Style({ stroke: new Stroke({ color: "#000000" }) });
  const filled = new Style({ fill: new Fill({ color: "rgba(0,0,0,0)" }) });
  const named = (id: string, geometry: Geometry, style?: Style | (() => void)) => {
    const f = new Feature(geometry);
    f.setId(id);
    if (style) f.setStyle(style);
    return f;
  };
  const layerWith = (features: Feature[], style: Style | null = filled) =>
    new VectorLayer({ source: new VectorSource({ features }), style });
  const near = (l: VectorLayer, place = [0, 0]) => featuresNear(l, place, RESOLUTION).map((h) => h.id);
  const square = (r: number) =>
    new Polygon([
      [
        [-r, -r],
        [r, -r],
        [r, r],
        [-r, r],
        [-r, -r],
      ],
    ]);

  it("finds what is within reach of the click, the top one first", () => {
    const l = layerWith([
      named("low", new Point([0, 0])),
      named("far", new Point([REACH + 1, 0])),
      named("top", new Point([REACH - 1, 0])),
    ]);
    expect(near(l)).toEqual(["top", "low"]);
    const many = Array.from({ length: MAX_HITS_PER_LAYER + 5 }, (_, i) => named(`${i}`, new Point([0, 0])));
    expect(near(layerWith(many))).toHaveLength(MAX_HITS_PER_LAYER);
  });

  it("goes by what the map draws: nothing without a style, and only the outline of an area without a fill", () => {
    const area = square(100 * REACH);
    expect(near(layerWith([named("area", area)]))).toEqual(["area"]);
    expect(near(layerWith([named("area", area)], outline))).toEqual([]);
    expect(near(layerWith([named("area", area, outline)]))).toEqual([]);
    expect(near(layerWith([named("area", area)], outline), [100 * REACH, 0])).toEqual(["area"]);
    expect(near(layerWith([named("hidden", new Point([0, 0]), () => {})]))).toEqual([]);
    expect(near(layerWith([named("bare", new Point([0, 0]))], null))).toEqual([]);
  });

  it("finds a shape that crosses the date line from both sides of it", () => {
    const across = new LineString([
      [HALF_WORLD - 1e6, 0],
      [HALF_WORLD + 1e6, 0],
    ]);
    const l = layerWith([named("track", across)], outline);
    expect(near(l, [HALF_WORLD - 5e5, 0])).toEqual(["track"]);
    expect(near(l, [-HALF_WORLD + 5e5, 0])).toEqual(["track"]);
    expect(near(l, [-HALF_WORLD + 15e5, 0])).toEqual([]);
  });

  it("reaches as many pixels on a map in degrees, on both sides of the date line", () => {
    const degrees = viewProjection({ map: { projection: "EPSG:4326" } });
    const l = layerWith([named("near", new Point([179.9, 60])), named("track", new Point([181, 60]))]);
    const find = (lon: number, resolution = 0.01) =>
      featuresNear(l, [lon, 60], resolution, degrees).map((h) => h.id);
    expect(find(179.9 - 0.01 * (HIT_TOLERANCE_PX - 0.5))).toEqual(["near"]);
    expect(find(179.9 - 0.01 * (HIT_TOLERANCE_PX + 0.5))).toEqual([]);
    expect(find(-179)).toEqual(["track"]);
    expect(find(-180.1)).toEqual(["near"]);
  });
});
