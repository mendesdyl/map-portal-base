// KML, KMZ and GeoJSON text to OpenLayers features. Heavy (fflate, OL format readers), so callers
// load this module with `await import("./vectorParse")` when a file is actually being read.
import { unzipSync } from "fflate";
import type { Feature } from "ol";
import GeoJSON from "ol/format/GeoJSON";
import KML from "ol/format/KML";
import { checkGeoJson, reportedError } from "../../services/errorReport";
import { looksLikeHtml } from "./vectorShared";

const isZip = (b: Uint8Array) => b.length > 3 && b[0] === 0x50 && b[1] === 0x4b;

/** KML text from a KML or KMZ payload (detected by the zip signature, not the file name). */
export function kmlText(bytes: Uint8Array): string {
  if (!isZip(bytes)) return new TextDecoder().decode(bytes);
  const files = unzipSync(bytes);
  const names = Object.keys(files);
  const name = names.find((n) => n.toLowerCase() === "doc.kml") ?? names.find((n) => /\.kml$/i.test(n));
  if (!name) throw new Error("KMZ contains no .kml file");
  return new TextDecoder().decode(files[name]);
}

const PROJ = { dataProjection: "EPSG:4326", featureProjection: "EPSG:3857" } as const;

const placemarks = (doc: Document) =>
  [...doc.getElementsByTagName("*")].filter((el) => el.localName === "Placemark").length;

/**
 * The parser stopped before the end. It keeps what came before, so a file that was cut off looks like a shorter
 * one. A prefix that was never declared (common in KML) is reported the same way, but some browsers read on.
 */
function cutShort(doc: Document, text: string): boolean {
  const report = doc.getElementsByTagName("parsererror")[0]?.textContent;
  if (report === undefined) return false;
  const errors = report?.match(/error on line[^\n]*/g) ?? [""];
  const sent = text.match(/<(?:[\w.-]+:)?Placemark\b/g)?.length ?? 0;
  return !errors.every((e) => e.includes("Namespace prefix")) || placemarks(doc) !== sent;
}

/** The features of a KML file; none when it has no placemarks. Throws for any other text and for half a file. */
export function parseKml(text: string): Feature[] {
  const doc = new DOMParser().parseFromString(text, "application/xml");
  if (doc.documentElement?.localName !== "kml") throw new Error(reportedError(text) ?? "not a KML file");
  if (cutShort(doc, text)) throw new Error("the KML file is damaged or not complete");
  const features = new KML({ extractStyles: true, showPointNames: false }).readFeatures(doc, PROJ);
  if (!features.some((f) => f.getGeometry()) && placemarks(doc))
    throw new Error("none of the placemarks can be read");
  return features;
}

export function parseGeoJson(text: string): Feature[] {
  if (looksLikeHtml(text)) throw new Error("not a GeoJSON file");
  const json: unknown = JSON.parse(text);
  checkGeoJson(json);
  return new GeoJSON().readFeatures(json, PROJ);
}
