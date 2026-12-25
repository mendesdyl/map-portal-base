// URL ⇄ state. Pure: no DOM, no history. See src/url/CLAUDE.md for the format.
//
//   ?v=-70.12,35.4,5.2          center lon,lat and zoom   (or bbox=w,s,e,n)
//   &d=2026-12-12[T18:30Z]      date (UTC), optional time for sub-daily layers
//   &d2=2026-12-20              range end
//   &bm=esri-dark-gray          basemap (omitted when default)
//   &l=<id>:o=80:p=alg&l=...    one per active layer, bottom → top
//
// Permalinks of an older portal (?layer1=<legacyId>&lat=&lon=&z=&date=YYYYMMDD&daysback=N) decode too.
import { makeInstance } from "../core/actions";
import { addDays, fromCompact, isIsoDate, isIsoTime } from "../core/dates";
import { wrapLon } from "../core/format";
import type { AppState, Config, IsoDate, IsoTime, LayerInstance } from "../core/types";
import { clampCrop } from "../core/crop";
import { LAYER_FIELDS, fmtNum, type UrlField } from "./layerFields";

export interface CodecContext {
  config: Config;
  /** legacyId → id (see core/config legacyIndex). */
  legacy: Map<string, string>;
  today: IsoDate;
  /** Current UTC time of day; when set, a time later than it on today is clamped. */
  nowTime?: IsoTime;
  /** The per-layer fields this portal knows. Default: the built-in ones. */
  fields?: readonly UrlField[];
}

/** Characters left unescaped in values: RFC 3986 allows them in a query and they read well. */
function esc(v: string): string {
  return encodeURIComponent(v).replace(/%2C/gi, ",").replace(/%3A/gi, ":");
}
/** Field values may not contain ':' raw (it separates fields), so escape it there. */
function escField(v: string): string {
  return encodeURIComponent(v).replace(/%2C/gi, ",");
}
function unesc(v: string): string {
  try {
    return decodeURIComponent(v.replace(/\+/g, " "));
  } catch {
    return v;
  }
}

/** Raw (undecoded) key/value pairs in order. Needed because decoding first would turn %3A into ':'. */
export function parseQuery(search: string): [string, string][] {
  return search
    .replace(/^[?#]/, "")
    .split("&")
    .filter(Boolean)
    .map((kv) => {
      const i = kv.indexOf("=");
      return i < 0 ? [unesc(kv), ""] : [unesc(kv.slice(0, i)), kv.slice(i + 1)];
    });
}

export function encodeLayer(
  inst: LayerInstance,
  config: Config,
  fields: readonly UrlField[] = LAYER_FIELDS,
): string {
  const cfg = config.layers.get(inst.id);
  const parts = [inst.id];
  const known = new Set<string>();
  for (const f of fields) {
    known.add(f.key);
    const v = f.encode(inst, cfg);
    if (v !== undefined) parts.push(`${f.key}=${escField(v)}`);
  }
  for (const [k, v] of Object.entries(inst.extra ?? {})) {
    if (!known.has(k) && /^[a-z][a-z0-9]*$/i.test(k)) parts.push(v === "" ? k : `${k}=${escField(v)}`);
  }
  return parts.join(":");
}

export function decodeLayer(raw: string, ctx: CodecContext): LayerInstance | null {
  const [rawId = "", ...fields] = raw.split(":");
  const idOrLegacy = unesc(rawId);
  const id = ctx.config.layers.has(idOrLegacy) ? idOrLegacy : ctx.legacy.get(idOrLegacy);
  if (!id) return null;
  const cfg = ctx.config.layers.get(id);
  const inst = makeInstance(id);
  const known = ctx.fields ?? LAYER_FIELDS;
  const extra: Record<string, string> = {};
  for (const f of fields) {
    const i = f.indexOf("=");
    const key = i < 0 ? f : f.slice(0, i);
    const value = i < 0 ? "" : unesc(f.slice(i + 1));
    const field = known.find((x) => x.key === key);
    if (field) {
      const { extra: more, ...patch } = field.decode(value, cfg) ?? {};
      Object.assign(inst, patch);
      Object.assign(extra, more);
    } else if (key) extra[key] = value;
  }
  if (inst.date && inst.date > ctx.today) inst.date = ctx.today;
  if (inst.crop) {
    const range = inst.range ?? [cfg?.style?.min ?? 0, cfg?.style?.max ?? 1];
    const crop = clampCrop(inst.crop, range);
    if (crop) inst.crop = crop;
    else delete inst.crop;
  }
  if (Object.keys(extra).length) inst.extra = extra;
  return inst;
}

export function encodeState(s: AppState, config: Config, fields?: readonly UrlField[]): string {
  const q: string[] = [];
  q.push(
    `v=${fmtNum(round(s.view.center[0], 4))},${fmtNum(round(s.view.center[1], 4))},${fmtNum(round(s.view.zoom, 2))}`,
  );
  q.push(`d=${s.date}${s.time ? `T${s.time}Z` : ""}`);
  if (s.dateEnd) q.push(`d2=${s.dateEnd}`);
  if (s.basemap !== config.app.defaultBasemap) q.push(`bm=${esc(s.basemap)}`);
  for (const l of s.layers) q.push(`l=${encodeLayer(l, config, fields)}`);
  return `?${q.join("&")}`;
}

const MODERN_KEYS: ReadonlySet<string> = new Set(["v", "bbox", "d", "d2", "bm", "l"]);
const isLegacyKey = (k: string) =>
  ["layer", "lat", "lon", "z", "date", "daysback", "time"].some((x) => k.includes(x));

/** True when the query names any state (modern or legacy); otherwise the app shows its defaults. */
export function hasState(search: string): boolean {
  return parseQuery(search).some(([k]) => MODERN_KEYS.has(k) || isLegacyKey(k));
}

/** True when the query sets the date itself (`d`, or a legacy `date`/`daysback` key). */
export function hasDate(search: string): boolean {
  return parseQuery(search).some(
    ([k]) => k === "d" || (!MODERN_KEYS.has(k) && (k.includes("date") || k.includes("daysback"))),
  );
}

/**
 * Decode a query over a base state (normally the defaults without the random featured layer).
 * Modern keys win; legacy keys fill in what modern keys don't set.
 */
export function decodeState(search: string, base: AppState, ctx: CodecContext): AppState {
  const pairs = parseQuery(search);
  const s: AppState = { ...base, view: { ...base.view }, layers: [] };
  let sawLayers = false;
  let sawModernView = false;

  // Legacy first, so modern keys override.
  let legacyView = false;
  let lon = -68;
  let lat = 35;
  let zoom = 2;
  for (const [k, raw] of pairs) {
    if (MODERN_KEYS.has(k)) continue;
    const v = unesc(raw);
    // Order matters: "daysback" contains no other key, but "date" must not swallow it.
    if (k.includes("layer")) {
      sawLayers = true;
      const inst = decodeLayer(raw, ctx);
      if (inst) s.layers.push(inst);
    } else if (k.includes("daysback")) {
      const n = Number(v);
      if (Number.isInteger(n) && n >= 0) s.date = addDays(ctx.today, -n);
    } else if (k.includes("date")) {
      const d = fromCompact(v) ?? (isIsoDate(v) ? v : null);
      if (d) s.date = d;
    } else if (k.includes("time")) {
      const [, hh, mm] = /^(\d{1,2}):?(\d{2})$/.exec(v) ?? [];
      if (hh && mm) {
        const hhmm = `${hh.padStart(2, "0")}:${mm}`;
        if (isIsoTime(hhmm)) s.time = hhmm;
      }
    } else if (k.includes("lat")) {
      legacyView = true;
      lat = Number(v);
    } else if (k.includes("lon")) {
      legacyView = true;
      lon = Number(v);
    } else if (k.includes("z")) {
      legacyView = true;
      zoom = Number(v);
    }
  }
  if (legacyView && Number.isFinite(lon) && Number.isFinite(lat) && Number.isFinite(zoom)) {
    s.view = { center: [wrapLon(lon), clampLat(lat)], zoom: clampZoom(zoom, ctx) };
  }

  for (const [k, raw] of pairs) {
    const v = unesc(raw);
    switch (k) {
      case "v": {
        const [x, y, z] = v.split(",").map(Number);
        if (x !== undefined && y !== undefined && z !== undefined && [x, y, z].every(Number.isFinite)) {
          s.view = { center: [wrapLon(x), clampLat(y)], zoom: clampZoom(z, ctx) };
          sawModernView = true;
        }
        break;
      }
      case "bbox": {
        if (sawModernView) break;
        const b = v.split(",").map(Number);
        if (b.length === 4 && b.every((n) => Number.isFinite(n)))
          s.view = viewFromBbox(b as [number, number, number, number], ctx);
        break;
      }
      case "d": {
        const [, date, time] = /^(\d{4}-\d{2}-\d{2})(?:T(\d{2}:\d{2})Z?)?$/.exec(v) ?? [];
        if (date && isIsoDate(date)) {
          s.date = date;
          s.time = time && isIsoTime(time) ? time : null;
        }
        break;
      }
      case "d2":
        if (isIsoDate(v)) s.dateEnd = v;
        break;
      case "bm":
        if (ctx.config.app.basemaps.some((b) => b.id === v)) s.basemap = v;
        break;
      case "l": {
        if (!sawLayers) {
          sawLayers = true;
          s.layers = [];
        }
        const inst = decodeLayer(raw, ctx);
        if (inst) s.layers.push(inst);
        break;
      }
    }
  }
  // Future dates are not selectable: clamp to today, and cap a time of day at the current time.
  if (s.date > ctx.today) s.date = ctx.today;
  if (s.dateEnd && s.dateEnd > ctx.today) s.dateEnd = ctx.today;
  if (s.time && s.date === ctx.today && ctx.nowTime && s.time > ctx.nowTime) s.time = ctx.nowTime;
  if (s.dateEnd && s.dateEnd < s.date) s.dateEnd = null;
  if (!sawLayers) s.layers = base.layers;
  s.selected = s.layers.at(-1)?.uid ?? null;
  return s;
}

/**
 * Keep uids of layers that survive a URL change (same id and pin, in order), so the map updates
 * them in place instead of rebuilding every layer on back/forward.
 */
export function reconcileUids(prev: LayerInstance[], next: LayerInstance[]): LayerInstance[] {
  const pool = [...prev];
  return next.map((n) => {
    const i = pool.findIndex((p) => p.id === n.id && p.date === n.date);
    if (i < 0) return n;
    const [match] = pool.splice(i, 1);
    return match ? { ...n, uid: match.uid } : n;
  });
}

function round(n: number, d: number): number {
  const f = 10 ** d;
  return Math.round(n * f) / f;
}
function clampLat(lat: number): number {
  return Math.max(-85, Math.min(85, lat));
}
function clampZoom(z: number, ctx: CodecContext): number {
  return Math.max(ctx.config.app.view.minZoom, Math.min(ctx.config.app.view.maxZoom, z));
}
/** Approximate view for a bbox on a ~1000 px wide map (the exact fit needs the map size). */
function viewFromBbox([w, s, e, n]: [number, number, number, number], ctx: CodecContext): AppState["view"] {
  const span = Math.max(1e-6, e >= w ? e - w : e + 360 - w);
  const zoom = clampZoom(Math.log2((360 * 1000) / 256 / span), ctx);
  const mercY = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (clampLat(lat) * Math.PI) / 360));
  const midY = (mercY(s) + mercY(n)) / 2;
  const midLat = (Math.atan(Math.exp(midY)) * 360) / Math.PI - 90;
  return { center: [wrapLon(w + span / 2), round(midLat, 5)], zoom: round(zoom, 2) };
}
