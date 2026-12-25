// URL templating for tiled and image sources that are addressed by date/time and tile coordinates
// rather than by file (xyz-time): OCView `{YYYY}/{YYYYMMDD}/{z}/{y}_{x}.png`, GOES
// `{YYYY}{DOY}{HH}{mm}/{z}/{x}/{-y}.png`. Pure: UTC calendar arithmetic only.
import type { IsoDate, IsoTime } from "../core/types";
import { parts } from "./calendar";

const TIME_TOKEN = /\{(YYYYMMDD|YYYY|MM|DD|DOY|HH|mm)\}/g;

/** Fill {YYYY} {MM} {DD} {YYYYMMDD} {DOY} (3 digits) {HH} {mm}. Tile tokens are left alone. */
export function fillTimeTokens(template: string, date: IsoDate, time: IsoTime | null = null): string {
  const p = parts(date, time);
  const values: Record<string, string> = {
    YYYY: p.YYYY,
    MM: p.MM,
    DD: p.DD,
    YYYYMMDD: `${p.YYYY}${p.MM}${p.DD}`,
    DOY: p.JJJ,
    HH: p.hh,
    mm: p.mm,
  };
  return template.replace(TIME_TOKEN, (_, k: string) => values[k] ?? "");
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

/** Round a time of day down to a multiple of `stepMinutes`. */
export function snapTime(time: IsoTime, stepMinutes: number): IsoTime {
  const [h = 0, m = 0] = time.split(":").map(Number);
  const total = Math.floor((h * 60 + m) / stepMinutes) * stepMinutes;
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}
