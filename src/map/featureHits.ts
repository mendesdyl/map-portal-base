// Vector features under a click, for the point popup. Reads what is already on the map (KML placemarks,
// GeoJSON snapshots, ArcGIS FeatureServer features): no refetch. Layers are found by the `uid` layerSync sets.
// Skipped: layers that claim their own clicks (My data).
import Feature, { type FeatureLike } from "ol/Feature";
import type { Geometry } from "ol/geom";
import type OlMap from "ol/Map";
import { answerOf } from "../core/answer";
import { effectivePopup, type FeatureInput } from "../services/featurePopup";
import type { FeatureProvider } from "./identify";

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

/** The features of a layer that the browser has drawn itself, so they are there at once. */
export const drawnFeatures: Readonly<FeatureProvider> = {
  id: "drawn-features",
  gives: "features",
  // A layer with `popup.query` is a picture of features: its service is asked instead.
  applies(cfg, traits) {
    const popup = effectivePopup(cfg, traits);
    return popup !== null && !popup.query;
  },
  identify: ({ map, pixel, inst }) =>
    answerOf(featureHitsAt(map, pixel, (uid) => uid === inst.uid).flatMap((h) => h.features)),
};

/** Pixels around the click that still count as a hit (fingers, thin outlines). */
export const HIT_TOLERANCE_PX = 6;
/** Features kept per layer: a click over hundreds of overlapping shapes is not a list worth building. */
export const MAX_HITS_PER_LAYER = 40;

const propsOf = (f: FeatureLike): Record<string, unknown> => {
  const { geometry: _g, ...props } = f.getProperties();
  return props;
};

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
      const id = f.getId();
      entry.features.push({
        id: id === undefined ? null : String(id),
        props: propsOf(f),
        olGeometry: f instanceof Feature ? (f.getGeometry() ?? null) : null,
      });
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
