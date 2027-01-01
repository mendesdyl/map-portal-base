// What a click on a feature shows in the point popup, from the layer's `popup` config. Pure: no DOM
// (except descriptionFields, which uses DOMParser when there is one), no OpenLayers. The UI sanitises any
// HTML description (services/sanitizeHtml.ts) and fetches the live reading (services/featureLive.ts).
import type { Extent4326, LayerConfig, LonLat, PopupConfig, PopupField, SourceTraits } from "../core/types";
import { descriptionFields, isBlankValue } from "./descriptionFields";
import { jsonError, readList } from "./errorReport";

/** A feature as the popup sees it: its id (KML Placemark id, GeoJSON id, OBJECTID) and its attributes. */
export interface FeatureInput {
  id: string | null;
  props: Record<string, unknown>;
  /** Esri JSON geometry in EPSG:4326, for ArcGIS query results (features on the map carry theirs separately). */
  geometry?: EsriGeometry;
}

/** The Esri JSON geometries a `/query` answer can carry (point, polyline, polygon), as plain data. */
export type EsriGeometry = { x: number; y: number } | { paths: number[][][] } | { rings: number[][][] };

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isPathList = (v: unknown): v is number[][][] =>
  Array.isArray(v) &&
  v.every((p) => Array.isArray(p) && p.every((c) => Array.isArray(c) && c.length >= 2 && c.every(isNum)));

/** A geometry from an ArcGIS answer when it is one of the three shapes, else undefined. */
export function esriGeometry(g: unknown): EsriGeometry | undefined {
  if (!g || typeof g !== "object") return undefined;
  const o = g as Record<string, unknown>;
  if (isNum(o["x"]) && isNum(o["y"])) return { x: o["x"], y: o["y"] };
  if (isPathList(o["rings"])) return { rings: o["rings"] };
  if (isPathList(o["paths"])) return { paths: o["paths"] };
  return undefined;
}

export interface CardRow {
  label: string;
  value: string;
  units?: string;
}
export interface CardLink {
  href: string;
  label: string;
}
export interface LiveRequest {
  url: string;
  /** Name of the live reader that reads the answer. */
  parser: string;
  units: string;
  maxAgeHours: number;
}
export interface FeatureCard {
  key: string;
  title: string;
  rows: CardRow[];
  links: CardLink[];
  /** HTML for the sanitizer, or plain text to escape. */
  description: { mode: "html" | "text"; raw: string } | null;
  live: LiveRequest | null;
}

export const DEFAULT_TITLE: readonly string[] = ["{name}", "{@id}"];
export const DEFAULT_LIVE_MAX_AGE_HOURS = 72;
export const DEFAULT_TOLERANCE_PX = 8;
export const DEFAULT_MAX_RECORDS = 5;

/** The popup settings that apply to a layer, or null when a click on it shows nothing. */
export function effectivePopup(cfg: Pick<LayerConfig, "popup">, traits: SourceTraits): PopupConfig | null {
  const p = cfg.popup;
  if (p === false) return null;
  if (!traits.clickable) return p ?? null;
  return { title: DEFAULT_TITLE, description: "html", ...p };
}

/** A value as trimmed text; null for blank, GIS "<Null>", arrays and plain objects (KML `{value}` objects are opened). */
export function textOf(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  if (typeof v === "object") {
    if ("value" in v && !Array.isArray(v)) return textOf((v as { value: unknown }).value);
    return null;
  }
  const s = String(v).trim();
  return isBlankValue(s) ? null : s;
}

export function featureValue(f: FeatureInput, key: string): unknown {
  return key === "@id" ? f.id : f.props[key];
}

/**
 * Fills `{field}` placeholders. Null when any is blank (so the next template is tried). `url` encodes the
 * values, except when the template is one placeholder alone (`{URL}`): that value is already a whole address.
 */
export function fillTemplate(tpl: string, f: FeatureInput, url = false): string | null {
  const encode = url && !/^\{@?[\w.-]+\}$/.test(tpl.trim());
  let missing = false;
  const out = tpl.replace(/\{(@?[\w.-]+)\}/g, (_m, key: string) => {
    const t = textOf(featureValue(f, key));
    if (t === null) {
      missing = true;
      return "";
    }
    return encode ? encodeURIComponent(t) : t;
  });
  const result = out.trim();
  return missing || result === "" ? null : result;
}

const MONTHS: readonly string[] = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

/** "Dec 15, 2026 14:30 UTC"; `year: false` gives "Dec 15, 14:30 UTC"; `time: false` gives "Dec 15, 2026". */
export function formatUtc(ms: number, opts: { year?: boolean; time?: boolean } = {}): string {
  const d = new Date(ms);
  const day = `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  const withYear = opts.year !== false;
  if (opts.time === false) return withYear ? `${day}, ${d.getUTCFullYear()}` : day;
  return `${day}, ${withYear ? `${d.getUTCFullYear()} ` : ""}${hh}:${mm} UTC`;
}

function formatField(text: string, raw: unknown, format: PopupField["format"]): string {
  if (format === "number") {
    const n = Number(text);
    return Number.isFinite(n) ? n.toLocaleString("en-US", { maximumFractionDigits: 2 }) : text;
  }
  if (format === "date" || format === "datetime") {
    const ms = typeof raw === "number" ? raw : /^-?\d{9,}$/.test(text) ? Number(text) : Date.parse(text);
    return Number.isFinite(ms) ? formatUtc(ms, { time: format === "datetime" }) : text;
  }
  return text;
}

function fieldRows(fields: PopupField[], f: FeatureInput): CardRow[] {
  const rows: CardRow[] = [];
  for (const spec of fields) {
    const raw = featureValue(f, spec.field);
    const text = textOf(raw);
    if (text === null) continue;
    if (spec.split) {
      for (const part of text.split(spec.split)) {
        const p = part.trim();
        if (!p) continue;
        const i = p.indexOf(": ");
        rows.push(i > 0 ? { label: p.slice(0, i), value: p.slice(i + 2) } : { label: spec.label, value: p });
      }
      continue;
    }
    rows.push({
      label: spec.label,
      value: formatField(text, raw, spec.format),
      ...(spec.units ? { units: spec.units } : {}),
    });
  }
  return rows;
}

const isWebUrl = (u: string) => /^https?:\/\//i.test(u);

function linkRows(popup: PopupConfig, f: FeatureInput): CardLink[] {
  const out: CardLink[] = [];
  for (const l of popup.links ?? []) {
    const href = fillTemplate(l.href, f, true);
    if (href && isWebUrl(href)) out.push({ href, label: l.label });
  }
  const list = popup.linksField ? f.props[popup.linksField] : null;
  if (Array.isArray(list)) {
    for (const item of list) {
      const o = item as { text?: unknown; href?: unknown } | null;
      const href = textOf(o?.href);
      if (href && isWebUrl(href)) out.push({ href, label: textOf(o?.text) ?? href });
    }
  }
  return out;
}

/** True when the popup config says to leave this feature out. */
export function isSkipped(popup: PopupConfig, f: FeatureInput): boolean {
  return (popup.skip ?? []).some((s) => textOf(featureValue(f, s.field)) === s.equals);
}

/** One feature's card, or null when it is skipped. `fallbackTitle` (the layer's name) stands in for a blank title. */
export function resolveCard(
  popup: PopupConfig,
  f: FeatureInput,
  fallbackTitle: string,
  index: number,
): FeatureCard | null {
  if (isSkipped(popup, f)) return null;
  let title = fallbackTitle;
  for (const t of popup.title ?? []) {
    const s = fillTemplate(t, f);
    if (s) {
      title = s;
      break;
    }
  }
  const rows = fieldRows(popup.fields ?? [], f);
  let description: FeatureCard["description"] = null;
  const mode = popup.description;
  const raw = textOf(f.props["description"]);
  if (raw && (mode === "html" || mode === "text")) description = { mode, raw };
  if (raw && mode === "fields") {
    const hide = new Set(popup.hide ?? []);
    const have = new Set(rows.map((r) => r.label));
    for (const r of descriptionFields(raw))
      if (!hide.has(r.label) && !have.has(r.label)) rows.push({ label: r.label, value: r.value });
  }
  let live: LiveRequest | null = null;
  if (popup.live) {
    const url = fillTemplate(popup.live.url, f, true);
    if (url && /^https:\/\//i.test(url))
      live = {
        url,
        parser: popup.live.parser,
        units: popup.live.units ?? "",
        maxAgeHours: popup.live.maxAgeHours ?? DEFAULT_LIVE_MAX_AGE_HOURS,
      };
  }
  return {
    key: f.id ?? String(index),
    title,
    rows,
    links: linkRows(popup, f),
    description,
    live,
  };
}

/** Ground metres covered by `tolerancePx` pixels at `lat`, for a resolution in metres per pixel at the equator. */
export function queryDistanceMetres(resolution: number, lat: number, tolerancePx: number): number {
  const m = resolution * Math.cos((lat * Math.PI) / 180) * tolerancePx;
  return Math.max(1, Math.round(Number.isFinite(m) ? m : 1));
}

/**
 * ArcGIS `/query` for the features within `near` of a point, metres or a box around it: raw field names, and the
 * geometry in EPSG:4326 simplified to about one screen pixel (`resolution` is metres per pixel at the equator) for the
 * map highlight.
 */
export function arcgisQueryUrl(
  serviceUrl: string,
  layer: number,
  [lon, lat]: LonLat,
  near: number | Extent4326,
  maxRecords: number,
  resolution = 1000,
): string {
  const asBox = typeof near !== "number";
  const p = new URLSearchParams({
    f: "json",
    where: "1=1",
    geometry: asBox ? JSON.stringify({ rings: ringsOf(near) }) : `${lon},${lat}`,
    geometryType: asBox ? "esriGeometryPolygon" : "esriGeometryPoint",
    inSR: "4326",
    spatialRel: "esriSpatialRelIntersects",
    ...(asBox ? {} : { distance: String(near), units: "esriSRUnit_Meter" }),
    outFields: "*",
    returnGeometry: "true",
    outSR: "4326",
    maxAllowableOffset: String(Number((Math.max(resolution, 0) / 111320).toPrecision(3))),
    resultRecordCount: String(maxRecords),
  });
  return `${serviceUrl.replace(/\/+$/, "")}/${layer}/query?${p}`;
}

/** The box as the outlines of a polygon, one for each side of the date line when it lies across. */
function ringsOf([west, south, east, north]: Extent4326): number[][][] {
  const [s, n] = [Math.max(-90, south), Math.min(90, north)];
  const ring = (w: number, e: number) =>
    [
      [w, s],
      [w, n],
      [e, n],
      [e, s],
      [w, s],
    ].map((corner) => corner.map((v) => Number(v.toFixed(6))));
  if (east - west >= 360) return [ring(-180, 180)];
  if (west < -180) return [ring(west + 360, 180), ring(-180, east)];
  if (east > 180) return [ring(west, 180), ring(-180, east - 360)];
  return [ring(west, east)];
}

/** The features of an ArcGIS query answer. Throws on an error, which ArcGIS sends with status 200. */
export function parseArcgisQuery(json: unknown): FeatureInput[] {
  const error = jsonError(json);
  if (error) throw new Error(error);
  const read = (f: unknown): FeatureInput | null => {
    const props = (f as { attributes?: unknown } | null)?.attributes;
    if (!props || typeof props !== "object") return null;
    const a = props as Record<string, unknown>;
    const id = a["OBJECTID"] ?? a["objectid"] ?? a["FID"] ?? null;
    const geometry = esriGeometry((f as { geometry?: unknown }).geometry);
    return { id: id === null ? null : String(id), props: a, ...(geometry ? { geometry } : {}) };
  };
  return readList((json as { features?: unknown } | null)?.features, read, "features");
}
