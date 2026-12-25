// Download links from a layer's `downloads` config: each is a URL template filled in with the date, the end of
// the range and the extent. Pure: no DOM, no OpenLayers.
import { isSubDaily, parseStep } from "../core/steps";
import type { DownloadConfig, Extent4326, IsoDate, IsoTime, LayerConfig } from "../core/types";
import { fillTimeTokens, snapTime } from "../time/template";

/** Where the extent comes from: the whole world, the visible map or a drawn rectangle. */
export type ExtentMode = "global" | "view" | "box";

/** What the date bar currently selects. `dateEnd` is the end of a range, or null for one date. */
export interface DataRequest {
  date: IsoDate;
  time: IsoTime | null;
  dateEnd: IsoDate | null;
}

export interface DataLink {
  /** `DownloadConfig.id`. */
  id: string;
  label: string;
  help?: string;
  url: string;
  /** Suggested file name when the link is saved. */
  filename: string;
  /** The dates the link asks for: "2026-01-08", or "2026-01-08 to 2026-01-11" when it takes a range. */
  when: string;
}

export const GLOBAL_EXTENT: Readonly<Extent4326> = [-180, -90, 180, 90];

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/** Up to 4 decimals, no trailing zeros (about 10 m). */
export function formatCoord(n: number): string {
  return String(Math.round(n * 1e4) / 1e4);
}

/** Clamp to the valid lon/lat range and order the corners; keeps requests the servers accept. */
export function normalizeExtent(e: Readonly<Extent4326>): Extent4326 {
  const [a, b, c, d] = e;
  const west = clamp(Math.min(a, c), -180, 180);
  const east = clamp(Math.max(a, c), -180, 180);
  const south = clamp(Math.min(b, d), -90, 90);
  const north = clamp(Math.max(b, d), -90, 90);
  return [west, south, east, north];
}

export function extentLabel(e: Readonly<Extent4326>): string {
  const [w, s, ea, n] = e.map(formatCoord);
  return `W ${w}, S ${s}, E ${ea}, N ${n}`;
}

const EXTENT_TOKEN = /\{(west|south|east|north)\}/g;

/** The download is cut to the extent; otherwise it is the same file whatever the extent. */
export const usesExtent = (d: Pick<DownloadConfig, "url">): boolean => d.url.search(EXTENT_TOKEN) >= 0;

/** A sub-daily product exists only on its own slots: 12:07 asks for the 12:00 file of an hourly one. */
function slotTime(cfg: LayerConfig, time: IsoTime | null): IsoTime | null {
  const step = parseStep(("time" in cfg.source && cfg.source.time?.step) || "");
  return step && isSubDaily(step) ? snapTime(time ?? "00:00", step.minutes) : time;
}

/** File name in the URL's path ("sst.nc" of "https://h/a/sst.nc?x=1"). */
const nameIn = (url: string): string => new URL(url).pathname.split("/").pop() ?? "";

function fill(cfg: LayerConfig, d: DownloadConfig, req: DataRequest, extent: Readonly<Extent4326>): DataLink {
  const [west, south, east, north] = normalizeExtent(extent).map(formatCoord) as [
    string,
    string,
    string,
    string,
  ];
  const box: Record<string, string> = { west, south, east, north };
  const end = req.dateEnd && req.dateEnd > req.date ? req.dateEnd : req.date;
  const time = slotTime(cfg, req.time);
  const put = (template: string) =>
    fillTimeTokens(template, req.date, time)
      .replaceAll("{start}", req.date)
      .replaceAll("{end}", end)
      .replace(EXTENT_TOKEN, (_, k: string) => box[k] ?? "");
  const url = put(d.url);
  return {
    id: d.id,
    label: d.label,
    ...(d.help ? { help: d.help } : {}),
    url,
    filename: (d.filename ? put(d.filename) : nameIn(url)) || cfg.id,
    when: d.url.includes("{end}") && end !== req.date ? `${req.date} to ${end}` : req.date,
  };
}

/** True when the layer's config has anything to download. */
export function hasDownloads(cfg: LayerConfig): boolean {
  return Boolean(cfg.downloads?.length);
}

/** Every download of the layer for this date, in config order. */
export function downloadLinks(cfg: LayerConfig, req: DataRequest, extent: Readonly<Extent4326>): DataLink[] {
  return (cfg.downloads ?? []).map((d) => fill(cfg, d, req, extent));
}

/**
 * The link the cart button adds: with the global extent the first whole file, else the first that is cut to
 * the extent. Falls back to whatever the layer offers.
 */
export function defaultLink(
  cfg: LayerConfig,
  req: DataRequest,
  mode: ExtentMode,
  extent: Readonly<Extent4326>,
): DataLink | null {
  const all = cfg.downloads ?? [];
  const d = all.find((x) => usesExtent(x) === (mode !== "global")) ?? all[0];
  return d ? fill(cfg, d, req, extent) : null;
}
