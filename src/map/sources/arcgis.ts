// ArcGIS reference services. "arcgis-mapserver" is a tile cache (`tiled: true`, XYZ tiles) or a dynamic
// MapServer (export images, one request per view). "arcgis-featureserver" is queried per view as
// EsriJSON (bbox strategy), simplified to the current resolution. crossOrigin is set only for hosts
// marked CORS-enabled in app.json; the FeatureServer family reads JSON, so it needs CORS outright.
import type { Feature } from "ol";
import EsriJSON from "ol/format/EsriJSON";
import ImageLayer from "ol/layer/Image";
import TileLayer from "ol/layer/Tile";
import VectorLayer from "ol/layer/Vector";
import { bbox as bboxStrategy } from "ol/loadingstrategy";
import { get as getProjection, type ProjectionLike } from "ol/proj";
import ImageArcGISRest from "ol/source/ImageArcGISRest";
import VectorSource from "ol/source/Vector";
import XYZ from "ol/source/XYZ";
import { failed } from "../../core/answer";
import { isCorsHost } from "../../core/config";
import type { ArcGisServiceSource, LayerConfig } from "../../core/types";
import type { AvailabilityProvider } from "../../services/availability";
import { jsonError, readList } from "../../services/errorReport";
import { whyNoAnswer } from "../../services/request";
import { createLayerData } from "../layerData";
import type { LayerContext, LayerFactory } from "../registry";
import { tiledAt } from "../tiling";
import { applySymbol, layerLabel, symbolStyle } from "./vectorShared";

type ServiceCfg = LayerConfig & { source: ArcGisServiceSource };

const zoomLimits = (c: LayerConfig) => ({
  ...(c.minZoom != null ? { minZoom: c.minZoom } : {}),
  ...(c.maxZoom != null ? { maxZoom: c.maxZoom } : {}),
});

/** Reports busy / error for an image or tile source, clearing on success. */
function trackImages(
  source: { on(t: string, f: () => void): unknown; un(t: string, f: () => void): unknown },
  kind: "image" | "tile",
  title: string,
  uid: string,
  ctx: LayerContext,
): () => void {
  let pending = 0;
  let ok = 0;
  let bad = 0;
  const settle = () => {
    if (pending > 0) return;
    if (bad > 0 && ok === 0) ctx.status({ level: "error", text: `${title}: could not load`, uid });
    else ctx.clearStatus?.(uid);
    ok = bad = 0;
  };
  const start = () => {
    if (pending === 0) ctx.status({ level: "busy", text: `Loading ${title}…`, uid });
    pending++;
  };
  const done = (good: boolean) => () => {
    pending = Math.max(0, pending - 1);
    if (good) ok++;
    else bad++;
    settle();
  };
  const [s, e, f] = [start, done(true), done(false)];
  source.on(`${kind}loadstart`, s);
  source.on(`${kind}loadend`, e);
  source.on(`${kind}loaderror`, f);
  return () => {
    source.un(`${kind}loadstart`, s);
    source.un(`${kind}loadend`, e);
    source.un(`${kind}loaderror`, f);
  };
}

export const mapServerLayer: LayerFactory = (cfg, inst, _state, ctx) => {
  const c = cfg as ServiceCfg;
  const src = c.source;
  const base = src.url.replace(/\/+$/, "");
  const crossOrigin = isCorsHost(ctx.app, base) ? "anonymous" : undefined;
  const title = layerLabel(c);
  if (src.tiled) {
    const source = new XYZ({
      ...tiledAt(`${base}/tile/{z}/{y}/{x}`, src),
      crossOrigin,
      maxZoom: c.maxZoom ?? 18,
      attributions: c.attribution,
    });
    const off = trackImages(source, "tile", title, inst.uid, ctx);
    return {
      layer: new TileLayer({ source, ...zoomLimits(c) }),
      update() {},
      dispose() {
        off();
        ctx.clearStatus?.(inst.uid);
        source.dispose();
      },
    };
  }
  const source = new ImageArcGISRest({
    url: base,
    params: { FORMAT: "png32", TRANSPARENT: "true", ...(src.layers ? { LAYERS: src.layers } : {}) },
    ratio: 1,
    crossOrigin,
    attributions: c.attribution,
  });
  const off = trackImages(source, "image", title, inst.uid, ctx);
  return {
    layer: new ImageLayer({ source, ...zoomLimits(c) }),
    update() {},
    dispose() {
      off();
      ctx.clearStatus?.(inst.uid);
      source.dispose();
    },
  };
};

/** Query URL for one view extent, in the units of its projection. Exported for tests. */
export function featureQueryUrl(
  base: string,
  extent: number[],
  resolution: number,
  layerId?: string,
  projection: ProjectionLike = "EPSG:3857",
): string {
  const on = getProjection(projection);
  const wkid = Number(on?.getCode().split(":")[1]);
  const [xmin = 0, y0 = 0, xmax = 0, y1 = 0] = extent;
  // OpenLayers asks for a little more than is in view. There is nothing beyond the poles, and not every service
  // takes such a latitude.
  const inDegrees = on?.getUnits() === "degrees";
  const [ymin, ymax] = inDegrees ? [Math.max(-90, y0), Math.min(90, y1)] : [y0, y1];
  const p = new URLSearchParams({
    f: "json",
    where: "1=1",
    outFields: layerId ?? "*",
    returnGeometry: "true",
    geometry: JSON.stringify({ xmin, ymin, xmax, ymax, spatialReference: { wkid } }),
    geometryType: "esriGeometryEnvelope",
    spatialRel: "esriSpatialRelIntersects",
    inSR: String(wkid),
    outSR: String(wkid),
    maxAllowableOffset: String(resolution),
  });
  return `${base.replace(/\/+$/, "")}/query?${p}`;
}

export function featureServerUnavailable(
  cfg: ServiceCfg,
  app: Parameters<typeof isCorsHost>[0],
): string | null {
  return isCorsHost(app, cfg.source.url) ? null : "The service host does not allow browsers to read it.";
}

export const featureServerAvailability: Readonly<AvailabilityProvider> = {
  type: "arcgis-featureserver",
  check: (cfg, env) => featureServerUnavailable(cfg as ServiceCfg, env.app),
};

export const featureServerLayer: LayerFactory = (cfg, inst, _state, ctx) => {
  const c = cfg as ServiceCfg;
  const src = c.source;
  const title = layerLabel(c);
  const format = new EsriJSON();
  const source = new VectorSource({ strategy: bboxStrategy });
  const layer = new VectorLayer({ source, style: symbolStyle(src.symbol), ...zoomLimits(c) });
  const blocked = featureServerUnavailable(c, ctx.app);
  if (blocked) {
    ctx.status({ level: "error", text: `${title}: unavailable. ${blocked}`, uid: inst.uid });
    return {
      layer,
      update() {},
      dataAt: () => failed(blocked),
      dispose: () => ctx.clearStatus?.(inst.uid),
    };
  }
  let disposed = false;
  const data = createLayerData();
  source.setLoader((extent, resolution, projection, success, failure) => {
    const here = data.load(extent);
    ctx.status({ level: "busy", text: `Loading ${title}…`, uid: inst.uid });
    fetch(featureQueryUrl(src.url, extent, resolution, undefined, projection))
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = (await res.json()) as { features?: unknown; exceededTransferLimit?: boolean } | null;
        const error = jsonError(json);
        if (error) throw new Error(error);
        // OpenLayers reads anything else as a feature without a place, or as an empty list.
        readList(json?.features, (f) => (f as { geometry?: object } | null)?.geometry ?? null, "features");
        const features = format.readFeatures(json, {
          featureProjection: projection,
          dataProjection: projection,
        }) as Feature[];
        if (disposed) return;
        applySymbol(features, src.symbol);
        source.addFeatures(features);
        success?.(features);
        if (json?.exceededTransferLimit) {
          here.failed(`only the first ${features.length} features here are shown`);
          ctx.status({
            level: "info",
            text: `${title}: showing the first ${features.length} features here; zoom in for the rest`,
            uid: inst.uid,
          });
        } else {
          here.done();
          ctx.clearStatus?.(inst.uid);
        }
      })
      .catch((e: Error) => {
        if (disposed) return;
        source.removeLoadedExtent(extent);
        failure?.();
        here.failed(whyNoAnswer(e));
        ctx.status({ level: "error", text: `${title}: could not load (${e.message})`, uid: inst.uid });
      });
  });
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
