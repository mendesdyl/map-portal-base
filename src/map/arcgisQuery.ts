// Features at a point from an ArcGIS MapServer that draws pictures: the layer's `popup.query` names the
// sublayer to ask.
import { answerOf, failed, type Answer } from "../core/answer";
import { isCorsHost } from "../core/config";
import type { ArcGisServiceSource } from "../core/types";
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

export const mapServerQuery: Readonly<FeatureProvider> = {
  id: "arcgis-query",
  gives: "features",
  applies: (cfg) => cfg.source.type === "arcgis-mapserver" && Boolean(cfg.popup && cfg.popup.query),
  async identify({ app, cfg, lonLat, resolution, signal, keyed }): Promise<Answer<HitFeature>> {
    const query = cfg.popup ? cfg.popup.query : undefined;
    if (!query) return { kind: "none" };
    const url = arcgisQueryUrl(
      (cfg.source as ArcGisServiceSource).url,
      query.layer,
      lonLat,
      queryDistanceMetres(resolution, lonLat[1], query.tolerancePx ?? DEFAULT_TOLERANCE_PX),
      query.maxRecords ?? DEFAULT_MAX_RECORDS,
      resolution,
    );
    if (!isCorsHost(app, url)) return failed("the service does not let this site read it");
    const res = await fetch(keyed(url), { signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const features = parseArcgisQuery(await res.json());
    return answerOf(features.map((f) => ({ ...f, olGeometry: esriToOl(f.geometry) })));
  },
};
