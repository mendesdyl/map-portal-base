// Features at a point from an ArcGIS MapServer that draws pictures: the layer's `popup.query` names the
// sublayer to ask.
import { fromLonLat, transformExtent } from "ol/proj";
import type Projection from "ol/proj/Projection";
import { answerOf, failed, type Answer } from "../core/answer";
import { isCorsHost } from "../core/config";
import type { ArcGisServiceSource, Extent4326, LonLat } from "../core/types";
import {
  arcgisQueryUrl,
  DEFAULT_MAX_RECORDS,
  DEFAULT_TOLERANCE_PX,
  parseArcgisQuery,
  queryDistanceMetres,
} from "../services/featurePopup";
import { esriToOl } from "./esriGeometry";
import type { HitFeature } from "./featureHits";
import type { FeatureProvider } from "./identify";
import { groundPixel, metresPerUnit, viewProjection } from "./projection";

/**
 * What is near enough to a click, `px` pixels to every side: a distance in metres where that is the same on the ground
 * all around. Where a pixel is clearly wider or higher than it should be for that, it is the box itself.
 */
export function clickArea(
  projection: Projection,
  lonLat: LonLat,
  resolution: number,
  px: number,
): number | Extent4326 {
  const [, lat] = lonLat;
  const [width, height] = groundPixel(projection, resolution, lat);
  if (Math.abs(width / height - 1) < 0.01) return queryDistanceMetres(resolution, lat, px);
  const [x = 0, y = 0] = fromLonLat(lonLat, projection);
  const reach = (px * resolution) / metresPerUnit(projection);
  return transformExtent([x - reach, y - reach, x + reach, y + reach], projection, "EPSG:4326") as Extent4326;
}

export const mapServerQuery: Readonly<FeatureProvider> = {
  id: "arcgis-query",
  gives: "features",
  applies: (cfg) => cfg.source.type === "arcgis-mapserver" && Boolean(cfg.popup && cfg.popup.query),
  async identify({ app, cfg, lonLat, resolution, signal, keyed }): Promise<Answer<HitFeature>> {
    const query = cfg.popup ? cfg.popup.query : undefined;
    if (!query) return { kind: "none" };
    const projection = viewProjection(app);
    const url = arcgisQueryUrl(
      (cfg.source as ArcGisServiceSource).url,
      query.layer,
      lonLat,
      clickArea(projection, lonLat, resolution, query.tolerancePx ?? DEFAULT_TOLERANCE_PX),
      query.maxRecords ?? DEFAULT_MAX_RECORDS,
      resolution,
    );
    if (!isCorsHost(app, url)) return failed("the service does not let this site read it");
    const res = await fetch(keyed(url), { signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const features = parseArcgisQuery(await res.json());
    return answerOf(features.map((f) => ({ ...f, olGeometry: esriToOl(f.geometry, projection) })));
  },
};
