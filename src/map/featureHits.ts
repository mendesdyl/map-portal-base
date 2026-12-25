// Vector features under a click, for the point popup. Reads what is already on the map (KML placemarks,
// GeoJSON snapshots, ArcGIS FeatureServer features): no refetch. Layers are found by the `uid` layerSync sets.
// Where nothing is drawn, the layer says whether its data is there (`dataAt`): until then the answer waits.
import type { Coordinate } from "ol/coordinate";
import { buffer, getBottomLeft, getBottomRight, getTopLeft, getTopRight, type Extent } from "ol/extent";
import Feature, { type FeatureLike } from "ol/Feature";
import type { Geometry } from "ol/geom";
import type BaseLayer from "ol/layer/Base";
import Layer, { inView } from "ol/layer/Layer";
import type OlMap from "ol/Map";
import { fromLonLat } from "ol/proj";
import VectorSource from "ol/source/Vector";
import type { StyleFunction } from "ol/style/Style";
import { getUid } from "ol/util";
import { answerOf, failed } from "../core/answer";
import { whyNoAnswer } from "../services/request";
import { effectivePopup, type FeatureInput } from "../services/featurePopup";
import type { FeatureAnswer, FeatureProvider } from "./identify";
import { dataAtOf, NOT_ON_THE_MAP, type NoData } from "./layerData";

/** A hit: the plain data the popup text uses, plus the OL geometry so the map can highlight it. */
export interface HitFeature extends FeatureInput {
  /** In map projection; null for features without one (render features). */
  olGeometry: Geometry | null;
}

export interface LayerHits {
  /** The layer instance (`LayerInstance.uid`). */
  uid: string;
  features: HitFeature[];
}

/** The features of a layer that the browser draws itself: what is under the click, or on its way to it. */
export const drawnFeatures: Readonly<FeatureProvider> = {
  id: "drawn-features",
  gives: "features",
  // A layer with `popup.query` is a picture of features: its service is asked instead.
  applies(cfg, traits) {
    const popup = effectivePopup(cfg, traits);
    return popup !== null && !popup.query;
  },
  identify({ map, pixel, inst, lonLat, resolution }) {
    const drawn = answerOf(featureHitsAt(map, pixel, (uid) => uid === inst.uid).flatMap((h) => h.features));
    return drawn.kind === "ok" ? drawn : loadedAt(map, inst.uid, fromLonLat(lonLat), resolution);
  },
};

const layerOf = (map: OlMap, uid: string) => map.getAllLayers().find((l) => l.get("uid") === uid);

/** False when a layer is only drawn at other zooms: then there is nothing of it to click, or to wait for. */
export function inZoomRange(map: OlMap, uid: string): boolean {
  const layer = layerOf(map, uid);
  return !layer || inView(layer.getLayerState(), map.getView().getState());
}

/**
 * What the layer's data has at `place`, as soon as the layer knows. A layer without `dataAt` never does: that is one
 * whose feature does not say how its data is doing, or a picture, which has no features to look for.
 */
function loadedAt(
  map: OlMap,
  uid: string,
  place: Coordinate,
  resolution: number,
): FeatureAnswer | Promise<FeatureAnswer> {
  const layer = layerOf(map, uid);
  if (!layer) return failed(NOT_ON_THE_MAP);
  const dataAt = dataAtOf(layer);
  const conclude = (why: NoData | undefined): ReturnType<typeof loadedAt> => {
    // Meanwhile another service may draw the layer: then that one has the answer.
    if (layerOf(map, uid) !== layer) return loadedAt(map, uid, place, resolution);
    const found = answerOf(featuresNear(layer, place, resolution));
    if (found.kind !== "none") return found;
    return why ?? (dataAt ? found : { kind: "unknown" });
  };
  const data = dataAt?.(place);
  if (!(data instanceof Promise)) return conclude(data);
  return (data as Promise<NoData | undefined>).catch((e: unknown) => failed(whyNoAnswer(e))).then(conclude);
}

/** Pixels around the click that still count as a hit (fingers, thin outlines). */
export const HIT_TOLERANCE_PX = 6;
/** Features kept per layer: a click over hundreds of overlapping shapes is not a list worth building. */
export const MAX_HITS_PER_LAYER = 40;

function hitOf(f: FeatureLike): HitFeature {
  const { geometry: _g, ...props } = f.getProperties();
  const id = f.getId();
  return {
    id: id === undefined ? null : String(id),
    props,
    olGeometry: f instanceof Feature ? (f.getGeometry() ?? null) : null,
  };
}

/**
 * The features that a layer has at `place`, the top one first, by the rules of the map: what has no style is not
 * drawn, and an area without a fill is only its outline. For what the map cannot be asked: features that came in
 * after its last picture, or a place that is out of view by now.
 */
export function featuresNear(layer: BaseLayer, place: Coordinate, resolution: number): HitFeature[] {
  const source = layer instanceof Layer ? (layer.getSource() as unknown) : null;
  if (!(source instanceof VectorSource)) return [];
  const [x = 0, y = 0] = place;
  const styled = layer as { getStyleFunction?(): StyleFunction | undefined };
  const isDrawn = (f: Feature, area: Extent) => {
    const shape = f.getGeometry();
    if (!shape?.intersectsExtent(area)) return false;
    const styleOf = f.getStyleFunction() ?? styled.getStyleFunction?.();
    // A layer without a style function (WebGL) draws all it has.
    if (!styleOf) return !styled.getStyleFunction;
    const styles = [styleOf(f, resolution) ?? []].flat();
    const inside = [getBottomLeft, getBottomRight, getTopLeft, getTopRight].every((corner) =>
      shape.intersectsCoordinate(corner(area)),
    );
    return styles.some((s) => !inside || s.getFill());
  };
  const [half = 0] = fromLonLat([180, 0]);
  const found = new Set<Feature>();
  // A shape across the date line can lie in the next world.
  for (const shift of [0, -2 * half, 2 * half]) {
    const area = buffer([x + shift, y, x + shift, y], HIT_TOLERANCE_PX * resolution);
    for (const f of source.getFeaturesInExtent(area) as Feature[]) if (isDrawn(f, area)) found.add(f);
  }
  return [...found]
    .sort((a, b) => Number(getUid(b)) - Number(getUid(a)))
    .slice(0, MAX_HITS_PER_LAYER)
    .map(hitOf);
}

/**
 * Features at `pixel` for every visible layer that has a `uid` and for which `enabled(uid)` is true,
 * topmost layer first (draw order), each feature once.
 */
export function featureHitsAt(map: OlMap, pixel: number[], enabled: (uid: string) => boolean): LayerHits[] {
  const byUid = new Map<string, { z: number; features: HitFeature[]; seen: Set<FeatureLike> }>();
  map.forEachFeatureAtPixel(
    pixel,
    (f, layer) => {
      const uid = layer?.get("uid") as string | undefined;
      if (!uid) return undefined;
      let entry = byUid.get(uid);
      if (!entry) {
        entry = { z: layer?.getZIndex() ?? 0, features: [], seen: new Set() };
        byUid.set(uid, entry);
      }
      if (entry.seen.has(f) || entry.features.length >= MAX_HITS_PER_LAYER) return undefined;
      entry.seen.add(f);
      entry.features.push(hitOf(f));
      return undefined;
    },
    {
      hitTolerance: HIT_TOLERANCE_PX,
      layerFilter: (l) =>
        l.getVisible() &&
        l.get("claimsClicks") !== true &&
        typeof l.get("uid") === "string" &&
        enabled(l.get("uid") as string),
    },
  );
  return [...byUid.entries()]
    .sort((a, b) => b[1].z - a[1].z)
    .map(([uid, e]) => ({ uid, features: e.features }));
}
