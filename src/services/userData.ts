// Shared types and input sniffing for user data (CSV, GeoJSON, KML/KMZ, ArcGIS URLs). Pure.
// Everything here runs in the browser; nothing is uploaded.

export type Position = [number, number];
export type UserGeometry =
  | { type: "Point"; coordinates: Position }
  | { type: "MultiPoint"; coordinates: Position[] }
  | { type: "LineString"; coordinates: Position[] }
  | { type: "MultiLineString"; coordinates: Position[][] }
  | { type: "Polygon"; coordinates: Position[][] }
  | { type: "MultiPolygon"; coordinates: Position[][][] };

export interface UserFeature {
  type: "Feature";
  id?: string | number;
  geometry: UserGeometry | null;
  properties: Record<string, unknown> | null;
}
export interface UserFeatureCollection {
  type: "FeatureCollection";
  features: UserFeature[];
}

/** An error whose message is meant for the user. */
export class UserDataError extends Error {}

export type InputKind = "csv" | "geojson" | "kml" | "kmz" | "arcgis" | "unknown";

const isUrl = (s: string) => /^https?:\/\//i.test(s.trim());

/** What an input is, from its name (file name or URL path) and, when the name is no help, its first bytes. */
export function classifyInput(name: string, head: Uint8Array | string = ""): InputKind {
  const clean = (name.split(/[?#]/, 1)[0] ?? "").toLowerCase();
  if (isUrl(name) && /\/(featureserver|mapserver|imageserver)(\/\d+)?\/?$/i.test(clean)) return "arcgis";
  if (/\.(csv|tsv)$/.test(clean)) return "csv";
  if (/\.(geojson|json)$/.test(clean)) return "geojson";
  if (/\.kmz$/.test(clean)) return "kmz";
  if (/\.kml$/.test(clean)) return "kml";
  if (typeof head !== "string" && head.length > 3 && head[0] === 0x50 && head[1] === 0x4b) return "kmz";
  const text = (
    typeof head === "string" ? head : new TextDecoder().decode(head.subarray(0, 512))
  ).trimStart();
  if (/^<(\?xml|kml)/i.test(text) && /<kml/i.test(text)) return "kml";
  if (text.startsWith("{") || text.startsWith("[")) return "geojson";
  if (text.includes(",") || text.includes("\t") || text.includes(";")) return "csv";
  return "unknown";
}

export function looksLikeUrl(s: string): boolean {
  return isUrl(s) && !/\s/.test(s.trim());
}

/** Last path segment of a file name or URL without the extension: the default layer title. */
export function titleFromName(name: string): string {
  if (isUrl(name)) {
    try {
      const u = new URL(name);
      const seg = u.pathname.split("/").filter(Boolean).pop() ?? u.host;
      return decodeURIComponent(seg);
    } catch {
      return name;
    }
  }
  return name.replace(/\.[a-z0-9]{1,8}$/i, "") || name;
}

const isPos = (p: unknown): p is Position =>
  Array.isArray(p) && p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]);
const deepOk = (c: unknown, depth: number): boolean =>
  depth === 0 ? isPos(c) : Array.isArray(c) && c.length > 0 && c.every((x) => deepOk(x, depth - 1));
const DEPTH: Readonly<Record<string, number>> = {
  Point: 0,
  MultiPoint: 1,
  LineString: 1,
  MultiLineString: 2,
  Polygon: 2,
  MultiPolygon: 3,
};

function geometryOk(g: unknown): g is UserGeometry {
  const o = g as { type?: string; coordinates?: unknown } | null;
  return Boolean(
    o && typeof o.type === "string" && o.type in DEPTH && deepOk(o.coordinates, DEPTH[o.type] ?? 0),
  );
}

/** Parse GeoJSON text (FeatureCollection, Feature or bare geometry) into a collection. Throws UserDataError. */
export function parseGeoJsonText(text: string, maxFeatures: number): UserFeatureCollection {
  let doc: unknown;
  try {
    doc = JSON.parse(text);
  } catch {
    throw new UserDataError("The file is not valid JSON.");
  }
  const o = doc as {
    type?: string;
    features?: unknown[];
    geometry?: unknown;
    crs?: { properties?: { name?: string } };
  };
  const crs = o?.crs?.properties?.name;
  if (crs && !/(CRS84|4326)/i.test(crs))
    throw new UserDataError(
      `The GeoJSON uses ${crs}; only longitude/latitude (WGS 84, EPSG:4326) is supported.`,
    );
  let raw: unknown[];
  if (o?.type === "FeatureCollection" && Array.isArray(o.features)) raw = o.features;
  else if (o?.type === "Feature") raw = [o];
  else if (o && typeof o.type === "string" && o.type in DEPTH)
    raw = [{ type: "Feature", geometry: o, properties: {} }];
  else
    throw new UserDataError("The file is JSON but not GeoJSON (no FeatureCollection, Feature or geometry).");
  if (raw.length > maxFeatures)
    throw new UserDataError(`The file has ${raw.length} features; the limit is ${maxFeatures}.`);
  const features: UserFeature[] = [];
  for (const f of raw as { geometry?: unknown; properties?: unknown; id?: string | number }[]) {
    if (!geometryOk(f?.geometry)) continue;
    features.push({
      type: "Feature",
      ...(f.id !== undefined ? { id: f.id } : {}),
      geometry: f.geometry,
      properties:
        f.properties && typeof f.properties === "object" ? (f.properties as Record<string, unknown>) : {},
    });
  }
  if (features.length === 0) throw new UserDataError("The GeoJSON has no features with usable coordinates.");
  return { type: "FeatureCollection", features };
}

/** Plain, readable text for a property value in a popup. */
export function displayValue(v: unknown): string {
  if (v === null || v === undefined) return "";
  return typeof v === "object" ? JSON.stringify(v) : String(v);
}

/** The text of `v` as an http(s) URL when it is one (a whole value, no spaces), else null. Only these become links. */
export function linkHref(v: unknown): string | null {
  const s = displayValue(v).trim();
  if (!/^https?:\/\/[^\s<>"]+$/i.test(s)) return null;
  try {
    return new URL(s).href;
  } catch {
    return null;
  }
}
