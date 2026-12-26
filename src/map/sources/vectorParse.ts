// KML, KMZ and GeoJSON text to OpenLayers features. Heavy (fflate, OL format readers), so callers
// load this module with `await import("./vectorParse")` when a file is actually being read.
import { unzipSync } from "fflate";
import type { Feature } from "ol";
import GeoJSON from "ol/format/GeoJSON";
import KML from "ol/format/KML";
import type { ProjectionLike } from "ol/proj";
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

/** Files are in longitude and latitude. The features are in the projection of the map they are for. */
const inMap = (featureProjection: ProjectionLike) => ({ dataProjection: "EPSG:4326", featureProjection });

const KML_NAMESPACE = "http://www.opengis.net/kml/2.2";
const GEOMETRY = /^(Point|LineString|LinearRing|Polygon|Model|Track|Multi(Geometry|Track))$/;

/**
 * The same text with the prefixes declared that it uses without saying what they stand for. They then count as KML,
 * which is how OpenLayers takes them. One too many does no harm (it is only in the text, or an inner tag declares it
 * and goes by that); one twice on the same tag would.
 */
function declarePrefixes(text: string): string {
  // The first tag, after the comments and instructions that may come before it. A ">" can be part of an attribute.
  const parts = /<!--[\s\S]*?(?:-->|$)|<\?[\s\S]*?(?:\?>|$)|(<[a-z_][\w.:-]*)((?:"[^"]*"|'[^']*'|[^"'>])*)/gi;
  for (const { 1: name, 2: attributes = "", index } of text.matchAll(parts)) {
    if (!name) continue;
    const prefixes = (list: string, pattern: RegExp) =>
      [...list.matchAll(pattern)].map((m) => m[1] ?? m[2] ?? "");
    const declared = prefixes(attributes, /xmlns:([\w.-]+)\s*=/g);
    const used = prefixes(text, /<([a-z_][\w.-]*):|\s([a-z_][\w.-]*):[\w.-]+\s*=/gi);
    const missing = [...new Set(used)].filter(
      (prefix) => !/^xml/i.test(prefix) && !declared.includes(prefix),
    );
    const end = index + name.length;
    return (
      text.slice(0, end) + missing.map((p) => ` xmlns:${p}="${KML_NAMESPACE}"`).join("") + text.slice(end)
    );
  }
  return text;
}

/**
 * Reads KML text. The parser keeps what comes before an error, so a file that was cut off looks like a shorter one:
 * the caller has to look for a `parsererror`. A prefix that was never declared is common in KML and an error too,
 * and browsers may report it alone and not the end that is missing. So it is put right before the errors count.
 */
function parseXml(text: string): Document {
  const parse = (xml: string) => new DOMParser().parseFromString(xml, "application/xml");
  const doc = parse(text);
  return doc.getElementsByTagName("parsererror").length ? parse(declarePrefixes(text)) : doc;
}

/**
 * The features of a KML file; none when it has no placemarks. Null when it only links to other files: those are not
 * read, so nobody knows what there is. Throws for any other text and for half a file.
 */
export function parseKml(text: string, projection: ProjectionLike = "EPSG:3857"): Feature[] | null {
  const doc = parseXml(text);
  const tags = [...doc.getElementsByTagName("*")].map((el) => el.localName);
  const [first = ""] = tags;
  // The standard asks for <kml>, but OpenLayers reads these too.
  const isPart = ["Document", "Folder", "Placemark"].includes(first) && tags.includes("Placemark");
  if (first !== "kml" && !isPart) throw new Error(reportedError(text) ?? "not a KML file");
  if (tags.includes("parsererror")) throw new Error("the KML file is damaged or not complete");
  const features = new KML({ extractStyles: true, showPointNames: false }).readFeatures(
    doc,
    inMap(projection),
  );
  if (features.some((f) => f.getGeometry())) return features;
  // A placemark may have only a name. One with a place that cannot be read is something else.
  if (tags.includes("Placemark") && (!features.length || tags.some((tag) => GEOMETRY.test(tag))))
    throw new Error("none of the placemarks can be read");
  return tags.includes("NetworkLink") ? null : features;
}

export function parseGeoJson(text: string, projection: ProjectionLike = "EPSG:3857"): Feature[] {
  if (looksLikeHtml(text)) throw new Error("not a GeoJSON file");
  const json: unknown = JSON.parse(text);
  checkGeoJson(json);
  return new GeoJSON().readFeatures(json, inMap(projection));
}
