// Daily file URLs for the KML/KMZ overlays: `{base}{YYYYMMDD}{addon}.{ext}`, or the portal's rolling
// `today` file for the current UTC date. Pure; the caller passes "today" so tests are deterministic.
import type { IsoDate } from "../core/types";
import { parts } from "./calendar";

export interface DatedUrlSource {
  url: string;
  todayUrl?: string;
}

/** True when the URL template depends on the date. */
export function isDated(url: string): boolean {
  return /\{(YYYYMMDD|YYYY|MM|DD|JJJ)\}/.test(url);
}

/** Fill `{YYYYMMDD}`, `{YYYY}`, `{MM}`, `{DD}`, `{JJJ}` for a date. */
export function fillDateTokens(url: string, date: IsoDate): string {
  const p = parts(date);
  return url
    .replace(/\{YYYYMMDD\}/g, p.YYYY + p.MM + p.DD)
    .replace(/\{YYYY\}/g, p.YYYY)
    .replace(/\{MM\}/g, p.MM)
    .replace(/\{DD\}/g, p.DD)
    .replace(/\{JJJ\}/g, p.JJJ);
}

/**
 * URLs to try for a date, best first. For today's date the portal asks for the rolling `today` file
 * (cache-busted, as the original does with `?dummy=`) and falls back to the dated file; any other
 * date uses the dated file only. Static URLs are returned unchanged.
 */
export function overlayUrls(src: DatedUrlSource, date: IsoDate, today: IsoDate, bust: number): string[] {
  if (!isDated(src.url)) return [src.url];
  const dated = fillDateTokens(src.url, date);
  if (date === today && src.todayUrl) {
    const sep = src.todayUrl.includes("?") ? "&" : "?";
    return [`${src.todayUrl}${sep}dummy=${bust}`, dated];
  }
  return [dated];
}
