// Shared by the vector families (kml, arcgis-featureserver, snapshot-vector): fetching bytes and
// config-driven symbols. Parsing (KML, KMZ, GeoJSON) is in vectorParse.ts, which callers load with
// import() so fflate and the OL format readers stay out of the first-paint bundle.
import type { Feature } from "ol";
import { Circle as CircleStyle, Fill, Stroke, Style } from "ol/style";
import type { VectorSymbol } from "../../core/types";
import { fetchWithin } from "../../services/request";
import type { StatusMessage } from "../../services/status";

export class HttpError extends Error {
  constructor(
    readonly status: number,
    url: string,
  ) {
    super(`HTTP ${status} for ${url}`);
  }
}

export type Fetcher = typeof fetch;

/** The file at `url`. Rejects when the server stays silent for `limitMs`. */
export async function fetchBytes(url: string, limitMs: number, signal?: AbortSignal): Promise<Uint8Array> {
  const { res, bytes } = await fetchWithin(limitMs, url, signal);
  if (!res.ok) throw new HttpError(res.status, url);
  return bytes();
}

/** A page served in place of a missing file (dev servers fall back to index.html) is not data. */
export function looksLikeHtml(text: string): boolean {
  return /^\s*<(!doctype html|html)/i.test(text);
}

/** Style from config; undefined leaves the KML's own styles (or OL's default) in charge. */
export function symbolStyle(symbol: VectorSymbol | undefined): Style | undefined {
  if (!symbol) return undefined;
  const stroke = symbol.stroke
    ? new Stroke({ color: symbol.stroke, width: symbol.strokeWidth ?? 1.5 })
    : undefined;
  const fill = symbol.fill ? new Fill({ color: symbol.fill }) : undefined;
  // An outline-only polygon has no fill to click on; a transparent one is drawn invisibly but still hit-tests.
  return new Style({
    stroke,
    fill: fill ?? new Fill({ color: "rgba(0,0,0,0)" }),
    image: new CircleStyle({
      radius: symbol.radius ?? 4,
      fill: fill ?? new Fill({ color: symbol.stroke ?? "#0b5394" }),
      stroke: stroke ?? new Stroke({ color: "#ffffff", width: 1 }),
    }),
  });
}

/** When a config symbol is set it replaces the file's own styles. */
export function applySymbol(features: Feature[], symbol: VectorSymbol | undefined): void {
  if (symbol) for (const f of features) f.setStyle(null);
}

export const layerLabel = (cfg: { title: string; shortTitle?: string }) => cfg.shortTitle ?? cfg.title;

/** The file came, and there is nothing to draw because of what is in it (KmlFile). It stays: the map is still empty. */
export const saysUnread = (title: string, unread: string, uid: string): StatusMessage => ({
  level: "info",
  standing: true,
  text: `${title}: the file ${unread}`,
  uid,
});
