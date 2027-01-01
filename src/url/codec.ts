// URL ⇄ state. Pure: no DOM, no history. See src/url/CLAUDE.md for the format.
//
//   ?v=-70.12,35.4,5.2          center lon,lat and zoom   (or bbox=w,s,e,n)
//   &d=2026-12-12[,7d]          the window (UTC): a day or a number of days, by the last one
//   &d=2026-12-12T18:30Z[,90m]  or a slot or a number of minutes, by the last one (see when.ts)
//   &bm=esri-dark-gray          basemap (omitted when default)
//   &l=<id>:o=80:p=alg&l=...    one per active layer, bottom → top
//
// Read, but no longer written: `d2=2026-12-20`, the last day of a range that starts at `d`.
// Permalinks of an older portal (?layer1=<legacyId>&lat=&lon=&z=&date=YYYYMMDD&daysback=N) decode too.
import { makeInstance } from "../core/actions";
import { addDays, fromCompact, instantAt, isIsoDate, isIsoTime, latestDate } from "../core/dates";
import { wrapLon } from "../core/format";
import { projectionOf, worldOf } from "../core/projection";
import type { AppState, Config, IsoDate, IsoTime, LayerInstance, When } from "../core/types";
import { clampCrop } from "../core/crop";
import { clampWindow, dayWindow, endDay, minuteWindow, sameWhen } from "../time/window";
import { LAYER_FIELDS, fmtNum, type UrlField } from "./layerFields";
import { decodeWhen, encodeWhen } from "./when";

export interface CodecContext {
  config: Config;
  /** legacyId → id (see core/config legacyIndex). */
  legacy: Map<string, string>;
  /** No window in a link ends later than this. */
  now: Date;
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
  when: When,
  fields: readonly UrlField[] = LAYER_FIELDS,
): string {
  const cfg = config.layers.get(inst.id);
  const parts = [inst.id];
  const known = new Set<string>();
  for (const f of fields) {
    known.add(f.key);
    const v = f.encode(inst, cfg, when);
    if (v !== undefined) parts.push(`${f.key}=${escField(v)}`);
  }
  for (const [k, v] of Object.entries(inst.extra ?? {})) {
    if (!known.has(k) && /^[a-z][a-z0-9]*$/i.test(k)) parts.push(v === "" ? k : `${k}=${escField(v)}`);
  }
  return parts.join(":");
}

/** `when` is the portal's window in the same link. */
export function decodeLayer(raw: string, ctx: CodecContext, when: When): LayerInstance | null {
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
      const { extra: more, ...patch } = field.decode(value, cfg, when) ?? {};
      Object.assign(inst, patch);
      Object.assign(extra, more);
    } else if (key) extra[key] = value;
  }
  if (inst.when) inst.when = clampWindow(inst.when, ctx.now);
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
  q.push(`d=${encodeWhen(s.when)}`);
  if (s.basemap !== config.app.defaultBasemap) q.push(`bm=${esc(s.basemap)}`);
  for (const l of s.layers) q.push(`l=${encodeLayer(l, config, s.when, fields)}`);
  return `?${q.join("&")}`;
}

/** About 1000 years: more than any archive, and still a day that can be written. */
const MAX_DAYS_BACK = 365_000;

const MODERN_KEYS: ReadonlySet<string> = new Set(["v", "bbox", "d", "d2", "bm", "l"]);
const isLegacyKey = (k: string) =>
  ["layer", "lat", "lon", "z", "date", "daysback", "time"].some((x) => k.includes(x));

/** True when the query names any state (modern or legacy); otherwise the app shows its defaults. */
export function hasState(search: string): boolean {
  return parseQuery(search).some(([k]) => MODERN_KEYS.has(k) || isLegacyKey(k));
}

/** True when the query sets the window itself (`d`, or a legacy `date`/`daysback` key). */
export function hasDate(search: string): boolean {
  return parseQuery(search).some(
    ([k]) => k === "d" || (!MODERN_KEYS.has(k) && (k.includes("date") || k.includes("daysback"))),
  );
}

/**
 * The window that a query asks for, never one in the future. `d` wins over the older portal's keys; what neither sets
 * comes from `base`.
 */
function whenOf(pairs: readonly [string, string][], base: When, now: Date): When {
  let day: IsoDate | null = null;
  let time: IsoTime | null = null;
  let own: When | null = null;
  let last: IsoDate | null = null;
  for (const [k, raw] of pairs) {
    const v = unesc(raw);
    if (k === "d") own = decodeWhen(v) ?? own;
    else if (k === "d2") last = isIsoDate(v) ? v : last;
    else if (MODERN_KEYS.has(k) || k.includes("layer")) continue;
    // Order matters: "daysback" contains no other key, but "date" must not swallow it.
    else if (k.includes("daysback")) {
      const n = Number(v);
      if (v.trim() && Number.isInteger(n) && n >= 0 && n <= MAX_DAYS_BACK) day = addDays(latestDate(now), -n);
    } else if (k.includes("date")) day = fromCompact(v) ?? (isIsoDate(v) ? v : day);
    else if (k.includes("time")) {
      const [, hh = "", mm = ""] = /^(\d{1,2}):?(\d{2})$/.exec(v) ?? [];
      const hhmm = `${hh.padStart(2, "0")}:${mm}`;
      if (isIsoTime(hhmm)) time = hhmm;
    }
  }
  const older = () => {
    if (time) return minuteWindow(instantAt(day ?? endDay(base), time));
    return day ? dayWindow(day) : base;
  };
  const when = clampWindow(own ?? older(), now);
  // A range counts up to its last day. A slot never had one that meant anything.
  if (!last || when.unit === "minute" || when.days > 1 || last <= when.end) return when;
  const range = clampWindow(dayWindow(last), now);
  const days = (Date.parse(range.end) - Date.parse(when.end)) / 86_400_000 + 1;
  return dayWindow(range.end, days);
}

/**
 * Decode a query over a base state (normally the defaults without the random featured layer).
 * Modern keys win; legacy keys fill in what modern keys don't set.
 */
export function decodeState(search: string, base: AppState, ctx: CodecContext): AppState {
  const pairs = parseQuery(search);
  // Before the layers: a pin may take its time of day from it.
  const when = whenOf(pairs, base.when, ctx.now);
  const s: AppState = { ...base, when, view: { ...base.view }, layers: [] };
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
    // The keys of `whenOf` first: "daysback", "date" and "time" must not be taken for one of these.
    if (k.includes("layer")) {
      sawLayers = true;
      const inst = decodeLayer(raw, ctx, when);
      if (inst) s.layers.push(inst);
    } else if (["daysback", "date", "time"].some((x) => k.includes(x))) continue;
    else if (k.includes("lat")) {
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
    s.view = { center: [wrapLon(lon), clampLat(lat, ctx)], zoom: clampZoom(zoom, ctx) };
  }

  for (const [k, raw] of pairs) {
    const v = unesc(raw);
    switch (k) {
      case "v": {
        const [x, y, z] = v.split(",").map(Number);
        if (x !== undefined && y !== undefined && z !== undefined && [x, y, z].every(Number.isFinite)) {
          s.view = { center: [wrapLon(x), clampLat(y, ctx)], zoom: clampZoom(z, ctx) };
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
      case "bm":
        if (ctx.config.app.basemaps.some((b) => b.id === v)) s.basemap = v;
        break;
      case "l": {
        if (!sawLayers) {
          sawLayers = true;
          s.layers = [];
        }
        const inst = decodeLayer(raw, ctx, when);
        if (inst) s.layers.push(inst);
        break;
      }
    }
  }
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
    const i = pool.findIndex((p) => p.id === n.id && sameWhen(p.when, n.when));
    if (i < 0) return n;
    const [match] = pool.splice(i, 1);
    return match ? { ...n, uid: match.uid } : n;
  });
}

function round(n: number, d: number): number {
  const f = 10 ** d;
  return Math.round(n * f) / f;
}
/** To the last whole degree that is on the map: 85 in Web Mercator. */
function clampLat(lat: number, ctx: CodecContext): number {
  const edge = Math.floor(worldOf(projectionOf(ctx.config.app)).maxLat);
  return Math.max(-edge, Math.min(edge, lat));
}
function clampZoom(z: number, ctx: CodecContext): number {
  return Math.max(ctx.config.app.view.minZoom, Math.min(ctx.config.app.view.maxZoom, z));
}
/** Approximate view for a bbox on a ~1000 px wide map (the exact fit needs the map size). */
function viewFromBbox([w, s, e, n]: [number, number, number, number], ctx: CodecContext): AppState["view"] {
  const span = Math.max(1e-6, e >= w ? e - w : e + 360 - w);
  const zoom = clampZoom(Math.log2((360 * 1000) / 256 / span), ctx);
  const { yOf, latOf } = worldOf(projectionOf(ctx.config.app));
  // The middle of the map, which is not that of the latitudes in Web Mercator.
  const midLat = latOf((yOf(clampLat(s, ctx)) + yOf(clampLat(n, ctx))) / 2);
  return { center: [wrapLon(w + span / 2), round(midLat, 5)], zoom: round(zoom, 2) };
}
