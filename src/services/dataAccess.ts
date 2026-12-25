// Download links from a layer's `downloads` config: each is a URL template filled in with the window and the
// extent. Pure: no DOM, no OpenLayers.
import { timeTemplate } from "../core/steps";
import type { DownloadConfig, Extent4326, LayerConfig, When } from "../core/types";
import { layerWindow } from "../time/layerWindow";
import { fillTimeTokens, usesWindow } from "../time/template";
import { toDayWindow, whenText } from "../time/window";

/** Where the extent comes from: the whole world, the visible map or a drawn rectangle. */
export type ExtentMode = "global" | "view" | "box";

export interface DataLink {
  /** `DownloadConfig.id`. */
  id: string;
  label: string;
  help?: string;
  url: string;
  /** Suggested file name when the link is saved. */
  filename: string;
  /** What the link asks for: "2026-01-11", or "2026-01-08 to 2026-01-11" when its address takes a window. */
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

/** File name in the URL's path ("sst.nc" of "https://h/a/sst.nc?x=1"). */
const nameIn = (url: string): string => new URL(url).pathname.split("/").pop() ?? "";

/**
 * `when` is the window that is asked for, and `at` the clock that the map worked it out with. A date token without a prefix means the day or slot that the layer shows on
 * the map; the start, the end and the length are those of the window it takes, and of a layer that takes none those
 * of the whole window in days, since a file can hold more than the map shows.
 */
function fill(
  cfg: LayerConfig,
  d: DownloadConfig,
  when: When,
  extent: Readonly<Extent4326>,
  at: Date,
): DataLink {
  const [west, south, east, north] = normalizeExtent(extent).map(formatCoord) as [
    string,
    string,
    string,
    string,
  ];
  const box: Record<string, string> = { west, south, east, north };
  const time = timeTemplate(cfg.source);
  const shown = layerWindow(time, when, at);
  const whole = time?.window ? shown : toDayWindow(when);
  const put = (template: string) =>
    fillTimeTokens(template, whole, shown).replace(EXTENT_TOKEN, (_, k: string) => box[k] ?? "");
  const url = put(d.url);
  return {
    id: d.id,
    label: d.label,
    ...(d.help ? { help: d.help } : {}),
    url,
    filename: (d.filename ? put(d.filename) : nameIn(url)) || cfg.id,
    when: whenText(usesWindow(d.url) ? whole : shown),
  };
}

/** True when the layer's config has anything to download. */
export function hasDownloads(cfg: LayerConfig): boolean {
  return Boolean(cfg.downloads?.length);
}

/** Every download of the layer for this window, in config order. `at` is `ActiveSources.clock`. */
export function downloadLinks(
  cfg: LayerConfig,
  when: When,
  extent: Readonly<Extent4326>,
  at: Date,
): DataLink[] {
  return (cfg.downloads ?? []).map((d) => fill(cfg, d, when, extent, at));
}

/**
 * The link the cart button adds: with the global extent the first whole file, else the first that is cut to
 * the extent. Falls back to whatever the layer offers.
 */
export function defaultLink(
  cfg: LayerConfig,
  when: When,
  mode: ExtentMode,
  extent: Readonly<Extent4326>,
  at: Date,
): DataLink | null {
  const all = cfg.downloads ?? [];
  const d = all.find((x) => usesExtent(x) === (mode !== "global")) ?? all[0];
  return d ? fill(cfg, d, when, extent, at) : null;
}
