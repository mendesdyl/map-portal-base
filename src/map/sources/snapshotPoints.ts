// "snapshot-points": point records from a JSON file shipped with the site, for data whose origin sends no
// CORS headers. Drawn with a plain symbol or, when the config has `classes`, one colour per class (a
// class-break renderer). Features carry every record field as a property. Never fetches the origin.
import Feature from "ol/Feature";
import Point from "ol/geom/Point";
import VectorLayer from "ol/layer/Vector";
import VectorSource from "ol/source/Vector";
import { fromLonLat } from "ol/proj";
import { Circle as CircleStyle, Fill, Stroke, Style } from "ol/style";
import type { LayerConfig, SnapshotPointsSource, VectorSymbol } from "../../core/types";
import type { AvailabilityProvider } from "../../services/availability";
import type { LegendBuilder } from "../../services/legend";
import { colorFor } from "../../services/pointClasses";
import { createLayerData } from "../layerData";
import type { LayerFactory } from "../registry";
import { layerLabel, looksLikeHtml } from "./vectorShared";
import { MISSING, snapshotMissing } from "./snapshotVector";

type PointsCfg = LayerConfig & { source: SnapshotPointsSource };

/** Features for the records of a snapshot (EPSG:3857). Records without a numeric position are skipped. */
export function pointFeatures(json: unknown, src: SnapshotPointsSource): Feature<Point>[] {
  const list = (json as Record<string, unknown> | null)?.[src.records];
  if (!Array.isArray(list)) return [];
  const [idKey, lonKey, latKey] = [src.idField ?? "id", src.lonField ?? "lon", src.latField ?? "lat"];
  const out: Feature<Point>[] = [];
  for (const rec of list as Record<string, unknown>[]) {
    const lon = rec[lonKey];
    const lat = rec[latKey];
    if (typeof lon !== "number" || typeof lat !== "number") continue;
    const f = new Feature({ ...rec, geometry: new Point(fromLonLat([lon, lat])) });
    f.setId(String(rec[idKey] ?? out.length));
    out.push(f as Feature<Point>);
  }
  return out;
}

function circle(symbol: VectorSymbol | undefined, fill: string | null): Style {
  return new Style({
    image: new CircleStyle({
      radius: symbol?.radius ?? 6,
      fill: new Fill({ color: fill ?? symbol?.fill ?? "#0b5394" }),
      stroke: new Stroke({ color: symbol?.stroke ?? "#ffffff", width: symbol?.strokeWidth ?? 1 }),
    }),
  });
}

/** Style function: one cached style per colour. */
export function pointStyle(src: SnapshotPointsSource): (f: import("ol/Feature").FeatureLike) => Style {
  const cache = new Map<string, Style>();
  return (f) => {
    const color = src.classes ? colorFor(f.get(src.classes.field), src.classes) : null;
    const key = color ?? "";
    let s = cache.get(key);
    if (!s) {
      s = circle(src.symbol, color);
      cache.set(key, s);
    }
    return s;
  };
}

export const snapshotPointsAvailability: Readonly<AvailabilityProvider> = {
  type: "snapshot-points",
  check: (cfg, env) => snapshotMissing(env.snapshots, (cfg as PointsCfg).source.file),
};

/** The legend lists the colour classes the points are drawn with. */
export const snapshotPointsLegend: LegendBuilder = ({ cfg }) => {
  const { classes } = (cfg as PointsCfg).source;
  return classes ? { classes } : {};
};

export const snapshotPointsLayer: LayerFactory = (cfg, inst, _state, ctx) => {
  const c = cfg as PointsCfg;
  const src = c.source;
  const title = layerLabel(c);
  const source = new VectorSource();
  const layer = new VectorLayer({
    source,
    style: pointStyle(src),
    ...(c.minZoom != null ? { minZoom: c.minZoom } : {}),
    ...(c.maxZoom != null ? { maxZoom: c.maxZoom } : {}),
  });
  let disposed = false;
  const data = createLayerData();
  const all = data.load();
  ctx.status({ level: "busy", text: `Loading ${title}…`, uid: inst.uid });
  void (async () => {
    try {
      const res = await fetch(ctx.snapshots.url(src.file));
      const text = await res.text();
      if (!res.ok || looksLikeHtml(text)) throw new Error("missing");
      const features = pointFeatures(JSON.parse(text), src);
      if (features.length === 0) throw new Error("empty");
      if (disposed) return;
      source.addFeatures(features);
      all.done();
      ctx.clearStatus?.(inst.uid);
    } catch {
      if (disposed) return;
      all.failed(MISSING);
      ctx.status({ level: "error", text: `${title}: unavailable. ${MISSING}`, uid: inst.uid });
    }
  })();
  return {
    layer,
    update() {},
    dataAt: data.dataAt,
    dispose() {
      disposed = true;
      data.dispose();
      ctx.clearStatus?.(inst.uid);
      source.dispose();
    },
  };
};
