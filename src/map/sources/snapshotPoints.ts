// "snapshot-points": point records from a JSON file shipped with the site, for data whose origin sends no
// CORS headers. Drawn with a plain symbol or, when the config has `classes`, one colour per class (a
// class-break renderer). Features carry every record field as a property. Never fetches the origin.
import Feature from "ol/Feature";
import Point from "ol/geom/Point";
import VectorLayer from "ol/layer/Vector";
import VectorSource from "ol/source/Vector";
import { fromLonLat, type ProjectionLike } from "ol/proj";
import { Circle as CircleStyle, Fill, Stroke, Style } from "ol/style";
import type { LayerConfig, SnapshotPointsSource, VectorSymbol } from "../../core/types";
import type { AvailabilityProvider } from "../../services/availability";
import { readList } from "../../services/errorReport";
import { silenceLimit } from "../../services/request";
import type { LegendBuilder } from "../../services/legend";
import { colorFor } from "../../services/pointClasses";
import { createLayerData } from "../layerData";
import { viewProjection } from "../projection";
import type { LayerFactory } from "../registry";
import { fetchBytes, layerLabel, looksLikeHtml } from "./vectorShared";
import { notLoaded, snapshotMissing } from "./snapshotVector";

type PointsCfg = LayerConfig & { source: SnapshotPointsSource };

/**
 * Features for the records of a snapshot, in the map's projection; none for an empty list. Records without a numeric position
 * are skipped. Throws when there is no list, or when no record in it has a position.
 */
export function pointFeatures(
  json: unknown,
  src: SnapshotPointsSource,
  projection: ProjectionLike = "EPSG:3857",
): Feature<Point>[] {
  const [idKey, lonKey, latKey] = [src.idField ?? "id", src.lonField ?? "lon", src.latField ?? "lat"];
  let count = 0;
  const read = (entry: unknown): Feature<Point> | null => {
    const rec = Object(entry) as Record<string, unknown>;
    const lon = rec[lonKey];
    const lat = rec[latKey];
    if (typeof lon !== "number" || typeof lat !== "number") return null;
    const f = new Feature({ ...rec, geometry: new Point(fromLonLat([lon, lat], projection)) });
    f.setId(String(rec[idKey] ?? count));
    count++;
    return f as Feature<Point>;
  };
  return readList((json as Record<string, unknown> | null)?.[src.records], read, src.records);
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
  const ctl = new AbortController();
  const data = createLayerData();
  const all = data.load();
  ctx.status({ level: "busy", text: `Loading ${title}…`, uid: inst.uid });
  void (async () => {
    try {
      const bytes = await fetchBytes(ctx.snapshots.url(src.file), silenceLimit(ctx.app), ctl.signal);
      const text = new TextDecoder().decode(bytes);
      if (looksLikeHtml(text)) throw new Error("missing");
      const features = pointFeatures(JSON.parse(text), src, viewProjection(ctx.app));
      if (ctl.signal.aborted) return;
      source.addFeatures(features);
      all.done();
      ctx.clearStatus?.(inst.uid);
    } catch (e) {
      if (ctl.signal.aborted) return;
      const { text, why } = notLoaded(title, e);
      all.failed(why);
      ctx.status({ level: "error", text, uid: inst.uid });
    }
  })();
  return {
    layer,
    update() {},
    dataAt: data.dataAt,
    dispose() {
      ctl.abort();
      data.dispose();
      ctx.clearStatus?.(inst.uid);
      source.dispose();
    },
  };
};
