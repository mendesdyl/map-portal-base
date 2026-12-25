import { describe, expect, it } from "vitest";
import type OlMap from "ol/Map";
import Feature from "ol/Feature";
import Point from "ol/geom/Point";
import { featureHitsAt, MAX_HITS_PER_LAYER } from "./featureHits";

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
