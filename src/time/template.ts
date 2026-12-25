// URL templating for tiled and image sources that are addressed by date/time and tile coordinates
// (xyz-time, gibs-wmts), e.g. `{YYYY}/{YYYYMMDD}/{z}/{y}_{x}.png` or
// `{YYYY}{DOY}{HH}{mm}/{z}/{x}/{-y}.png`. Pure: UTC calendar arithmetic only.
//
// A date token without a prefix is the end of the window: the day, or the slot, that a layer of one day or slot shows.
import type { When } from "../core/types";
import { dayOf, timeOf } from "../core/dates";
import { parts } from "./calendar";
import { lengthOf, MAX_MINUTES, momentOf, startOf } from "./window";

/** What a moment is written with. {JJJ} is another name for {DOY}. */
export const DATE_TOKENS = ["YYYYMMDD", "YYYY", "MM", "DD", "DOY", "JJJ", "HH", "mm"] as const;
/** What only a window has; besides these, `{start:HH}` and `{end:HH}` for every date token. */
export const WINDOW_TOKENS = ["start", "end", "days", "minutes"] as const;

/** Every time token. A new one each time: a global expression remembers where it was. */
const anyToken = () =>
  new RegExp(`\\{(?:(start|end):)?(${DATE_TOKENS.join("|")})\\}|\\{(${WINDOW_TOKENS.join("|")})\\}`, "g");

/** Whether an address depends on time at all. */
export const hasTimeTokens = (template: string): boolean => template.search(anyToken()) >= 0;

/** Whether it asks for more than the end of the window. */
export const usesWindow = (template: string): boolean => /\{(start(:\w+)?|days|minutes)\}/.test(template);

function datePart(at: string, token: string): string {
  const p = parts(dayOf(at), timeOf(at));
  const values: Record<string, string> = {
    YYYY: p.YYYY,
    MM: p.MM,
    DD: p.DD,
    YYYYMMDD: `${p.YYYY}${p.MM}${p.DD}`,
    DOY: p.JJJ,
    JJJ: p.JJJ,
    HH: p.hh,
    mm: p.mm,
  };
  return values[token] ?? "";
}

/**
 * Fill the time tokens; tile tokens are left alone.
 *
 * - `{YYYY} {MM} {DD} {YYYYMMDD} {DOY} {HH} {mm}`: the end of the window. A day has no time of day: 00 and 00.
 * - `{start:YYYY}` and so on: where it starts, on 00:00 of its first day or `minutes` before its end. `{end:YYYY}` is
 *   the same as `{YYYY}`.
 * - `{start}` and `{end}`: the same in ISO 8601, as the window counts: "2026-12-06", or "2026-12-11T18:30Z".
 * - `{days}`, `{minutes}`: its length. A window of minutes is 1 day at most, a day is 1440 minutes.
 *
 * `shown` is where the tokens without a prefix come from, when that is not the end of `w`.
 */
export function fillTimeTokens(template: string, w: When, shown: When = w): string {
  const start = startOf(w);
  const whole: Record<string, string> = {
    start: w.unit === "day" ? dayOf(start) : start,
    end: w.end,
    days: String(w.unit === "day" ? w.days : 1),
    minutes: String(lengthOf(w) * (w.unit === "day" ? MAX_MINUTES : 1)),
  };
  return template.replace(anyToken(), (_, side?: string, token?: string, ofWindow?: string) => {
    if (ofWindow) return whole[ofWindow] ?? "";
    return datePart(side === "start" ? start : momentOf(side ? w : shown), token ?? "");
  });
}

/**
 * Fill {z} (grid level plus zoomOffset), {x}, {y} (row from the top) and {-y} (TMS row from the
 * bottom). `rows` is the number of tile rows at this level, needed for {-y}.
 */
export function fillTileTokens(
  template: string,
  tile: { z: number; x: number; y: number },
  rows: number,
  zoomOffset = 0,
): string {
  return template
    .replace(/\{z\}/g, String(tile.z + zoomOffset))
    .replace(/\{x\}/g, String(tile.x))
    .replace(/\{-y\}/g, String(rows - 1 - tile.y))
    .replace(/\{y\}/g, String(tile.y));
}

/** Resolutions (units per pixel) of a grid whose root level is one tile tall: level z has 2^z rows. */
export function gridResolutions(extentHeight: number, tileSize: number, levels: number): number[] {
  return Array.from({ length: levels }, (_, z) => extentHeight / tileSize / 2 ** z);
}
