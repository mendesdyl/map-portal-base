// Map side of "value at a point": a click (or Enter on the focused map, which asks about the map centre),
// a one-shot "pick a point" mode for the time-series tool, and the markers that show the chosen points.
// A click is ignored while a drawing tool is active (the download-extent rectangle).
import type OlMap from "ol/Map";
import Feature from "ol/Feature";
import Draw from "ol/interaction/Draw";
import DragBox from "ol/interaction/DragBox";
import DragZoom from "ol/interaction/DragZoom";
import type { Geometry } from "ol/geom";
import Point from "ol/geom/Point";
import VectorLayer from "ol/layer/Vector";
import VectorSource from "ol/source/Vector";
import { Circle as CircleStyle, Fill, Stroke, Style } from "ol/style";
import { fromLonLat, toLonLat } from "ol/proj";
import type { LonLat } from "../core/types";
import { wrapLon } from "../core/format";
import type { MapApi } from "./createMap";

export type PointSource = "click" | "keyboard";
export interface PointEvent {
  lonLat: LonLat;
  source: PointSource;
  /** Map pixel of the point (the map centre for a keyboard request), for feature hit-testing. */
  pixel: [number, number];
  /** View resolution in EPSG:3857 metres per pixel, to turn a pixel tolerance into ground distance. */
  resolution: number;
}

export interface PointQuery {
  /** Subscribe to points the user asked about (a click, or Enter on the map). */
  onPoint(fn: (e: PointEvent) => void): () => void;
  /** Resolve with the next clicked point, or null when cancelled (Esc, or `cancelPick`). */
  pick(): Promise<LonLat | null>;
  cancelPick(): void;
  isPicking(): boolean;
  /** The last point asked about with a click or Enter, or null. */
  lastPoint(): LonLat | null;
  /** The map centre as a point (wrapped into ±180). */
  centre(): LonLat;
  /** Window (client) coordinates of a lon/lat, or null when it is not on screen. */
  screenPoint(lonLat: LonLat): [number, number] | null;
  /** Show a marker for `key` ("value", "series"), or remove it (null). */
  setMarker(key: string, lonLat: LonLat | null): void;
  /** Outline a map feature (geometry in map projection) to show which one the popup is about, or clear it (null). */
  setHighlight(geometry: Geometry | null): void;
}

/** True while a Draw or DragBox interaction (other than the built-in shift-drag zoom) is active. */
export function drawingActive(map: OlMap): boolean {
  return map
    .getInteractions()
    .getArray()
    .some((i) => (i instanceof Draw || (i instanceof DragBox && !(i instanceof DragZoom))) && i.getActive());
}

const MARKER_COLOURS: Record<string, string> = { value: "#ffd34d", series: "#ff7a45" };
const cache = new WeakMap<OlMap, PointQuery>();

export function pointQuery(api: MapApi): PointQuery {
  const known = cache.get(api.map);
  if (known) return known;
  const map = api.map;
  const fns = new Set<(e: PointEvent) => void>();
  const markers = new Map<string, Feature<Point>>();
  const source = new VectorSource<Feature<Point>>();
  map.addLayer(
    new VectorLayer({
      source,
      zIndex: 950,
      properties: { role: "point-marker" },
      style: (f) => {
        const colour = MARKER_COLOURS[String(f.get("key"))] ?? "#ffd34d";
        return new Style({
          image: new CircleStyle({
            radius: 7,
            fill: new Fill({ color: colour }),
            stroke: new Stroke({ color: "#14202b", width: 2 }),
          }),
        });
      },
    }),
  );

  const hlSource = new VectorSource<Feature<Geometry>>();
  const halo = new Stroke({ color: "#14202b", width: 6 });
  const ring = new Stroke({ color: "#ffd34d", width: 3 });
  map.addLayer(
    new VectorLayer({
      source: hlSource,
      zIndex: 940,
      properties: { role: "point-highlight" },
      style: (f) => {
        const type = f.getGeometry()?.getType();
        if (type === "Point" || type === "MultiPoint")
          return [
            new Style({ image: new CircleStyle({ radius: 11, stroke: halo }) }),
            new Style({ image: new CircleStyle({ radius: 11, stroke: ring }) }),
          ];
        const fill = new Fill({ color: "rgba(255, 211, 77, 0.18)" });
        return [new Style({ stroke: halo }), new Style({ stroke: ring, fill })];
      },
    }),
  );

  let last: LonLat | null = null;
  let picking: ((p: LonLat | null) => void) | null = null;
  const stopPicking = (result: LonLat | null) => {
    const done = picking;
    picking = null;
    map.getTargetElement()?.style.removeProperty("cursor");
    document.removeEventListener("keydown", onPickKey, true);
    done?.(result);
  };
  const onPickKey = (e: KeyboardEvent) => {
    if (e.key !== "Escape") return;
    e.stopPropagation();
    e.preventDefault();
    stopPicking(null);
  };
  const lonLatOf = (coordinate: number[]): LonLat => {
    const [lon, lat] = toLonLat(coordinate) as [number, number];
    return [wrapLon(lon), lat];
  };

  // A drawing tool removes itself just after the click that finishes a shape, but `singleclick` arrives
  // ~250 ms later: remember whether a tool was active when the click itself happened.
  let drawingAtClick = false;
  map.on("click", () => {
    drawingAtClick = drawingActive(map);
  });
  // singleclick waits out a possible double click (which zooms), so a zoom gesture is not a query.
  map.on("singleclick", (e) => {
    if (picking) return stopPicking(lonLatOf(e.coordinate));
    // A click on one of the user's own features (layers flagged `claimsClicks`, see map/userData.ts) opens
    // that feature's popup instead of the point-value popup.
    if (
      map.hasFeatureAtPixel(e.pixel, { hitTolerance: 8, layerFilter: (l) => l.get("claimsClicks") === true })
    )
      return;
    if (drawingAtClick || drawingActive(map)) return;
    const p: PointEvent = {
      lonLat: lonLatOf(e.coordinate),
      source: "click",
      pixel: [e.pixel[0] ?? 0, e.pixel[1] ?? 0],
      resolution: map.getView().getResolution() ?? 1,
    };
    last = p.lonLat;
    fns.forEach((fn) => fn(p));
  });

  // Enter on the focused map itself (not on a control inside it): ask about the map centre.
  const target = map.getTargetElement();
  target?.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || e.target !== target || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
    if (drawingActive(map) || picking) return;
    e.preventDefault();
    const px = map.getPixelFromCoordinate(map.getView().getCenter() ?? [0, 0]);
    const p: PointEvent = {
      lonLat: q.centre(),
      source: "keyboard",
      pixel: [px?.[0] ?? 0, px?.[1] ?? 0],
      resolution: map.getView().getResolution() ?? 1,
    };
    last = p.lonLat;
    fns.forEach((fn) => fn(p));
  });

  const q: PointQuery = {
    onPoint(fn) {
      fns.add(fn);
      return () => fns.delete(fn);
    },
    pick() {
      stopPicking(null);
      return new Promise((resolve) => {
        picking = resolve;
        map.getTargetElement()?.style.setProperty("cursor", "crosshair");
        document.addEventListener("keydown", onPickKey, true);
      });
    },
    lastPoint: () => last,
    cancelPick: () => stopPicking(null),
    isPicking: () => picking !== null,
    centre() {
      return lonLatOf(map.getView().getCenter() ?? [0, 0]);
    },
    screenPoint(lonLat) {
      const px = map.getPixelFromCoordinate(fromLonLat(lonLat));
      const rect = map.getTargetElement()?.getBoundingClientRect();
      return px && rect ? [rect.left + (px[0] ?? 0), rect.top + (px[1] ?? 0)] : null;
    },
    setHighlight(geometry) {
      hlSource.clear();
      if (geometry) hlSource.addFeature(new Feature(geometry));
    },
    setMarker(key, lonLat) {
      const old = markers.get(key);
      if (old) {
        source.removeFeature(old);
        markers.delete(key);
      }
      if (!lonLat) return;
      const f = new Feature(new Point(fromLonLat(lonLat)));
      f.set("key", key);
      source.addFeature(f);
      markers.set(key, f);
    },
  };
  cache.set(map, q);
  return q;
}
