// Dated file URLs for the KML/KMZ overlays: `{base}{YYYYMMDD}{addon}.{ext}`, or the service's rolling
// `today` file for the current UTC date. Pure; the caller passes "today" so tests are deterministic.
import type { IsoDate, When } from "../core/types";
import { fillTimeTokens, hasTimeTokens } from "./template";
import { endDay, firstDay } from "./window";

export interface DatedUrlSource {
  url: string;
  todayUrl?: string;
}

/**
 * URLs to try for what the layer shows, best first. For today alone the rolling `today` file goes first
 * (cache-busted with `?dummy=`) and falls back to the dated file; anything else uses the dated file only. Static
 * URLs are returned unchanged.
 */
export function overlayUrls(src: DatedUrlSource, when: When, today: IsoDate, bust: number): string[] {
  if (!hasTimeTokens(src.url)) return [src.url];
  const dated = fillTimeTokens(src.url, when);
  if (firstDay(when) === today && endDay(when) === today && src.todayUrl) {
    const sep = src.todayUrl.includes("?") ? "&" : "?";
    return [`${src.todayUrl}${sep}dummy=${bust}`, dated];
  }
  return [dated];
}
