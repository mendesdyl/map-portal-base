// ArcGIS query geometry (Esri JSON, EPSG:4326, from services/featurePopup.ts) as an OL geometry in map projection,
// for the point popup's highlight.
import EsriJSON from "ol/format/EsriJSON";
import type { Geometry } from "ol/geom";
import type { EsriGeometry } from "../services/featurePopup";

const format: Readonly<EsriJSON> = new EsriJSON();

export function esriToOl(g: EsriGeometry | undefined): Geometry | null {
  if (!g) return null;
  try {
    return format.readGeometry(g, { dataProjection: "EPSG:4326", featureProjection: "EPSG:3857" }) ?? null;
  } catch {
    return null;
  }
}
