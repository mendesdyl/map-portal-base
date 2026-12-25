// The services that can draw a layer, in order: the layer's own source first, then its fallbacks.
// Pure: the map decides when to move on (map/fallback.ts), the UI reads which one is in use.
import type { Config, IsoDate, LayerConfig, LayerFallback, LayerSource, ServiceConfig } from "./types";

/** URL that identifies a source's host, whatever the source family calls it. */
export function sourceUrl(source: LayerSource): string | null {
  if ("base" in source) return source.base;
  if ("url" in source) return source.url;
  return "origin" in source ? (source.origin ?? null) : null;
}

/**
 * True for services whose pixels we read and paint in the layer's own palette, so palette, colour range,
 * crop and out-of-range controls all work whatever the server supports.
 */
export function isRepainted(source: LayerSource): boolean {
  return source.type === "gibs-wmts";
}

/** Number of services that can draw the layer (at least 1). */
export function chainLength(cfg: LayerConfig): number {
  return 1 + (cfg.fallbacks?.length ?? 0);
}

/** The fallback at a chain position; null for position 0 (the layer's own source). */
export function fallbackAt(cfg: LayerConfig, index: number): LayerFallback | null {
  return index > 0 ? (cfg.fallbacks?.[index - 1] ?? null) : null;
}

/** True when the service at `index` covers the date. The layer's own source is always worth asking. */
export function covers(cfg: LayerConfig, index: number, date: IsoDate): boolean {
  const f = fallbackAt(cfg, index);
  if (!f) return index === 0;
  return (!f.start || date >= f.start) && (!f.end || date <= f.end);
}

/** The next chain position after `index` that covers the date, or null when there is none. */
export function nextIndex(cfg: LayerConfig, index: number, date: IsoDate): number | null {
  for (let i = index + 1; i < chainLength(cfg); i++) if (covers(cfg, i, date)) return i;
  return null;
}

const resolved = new WeakMap<LayerConfig, Map<number, LayerConfig>>();

/**
 * The layer as drawn by the service at `index`: same id, title, palette and range, with that service's
 * source and credit. Code that branches on `source.type` must use this, not the plain config. Position 0
 * is the config itself; each position always gives the same object.
 */
export function layerVia(cfg: LayerConfig, index: number): LayerConfig {
  const f = fallbackAt(cfg, index);
  if (!f) return cfg;
  let byIndex = resolved.get(cfg);
  if (!byIndex) resolved.set(cfg, (byIndex = new Map()));
  let via = byIndex.get(index);
  if (!via) {
    via = {
      ...cfg,
      source: f.source,
      service: f.service,
      ...(f.attribution ? { attribution: f.attribution } : {}),
    };
    // Version and data type describe the product drawn, never the one it stands in for.
    delete via.version;
    delete via.dataType;
    if (f.version) via.version = f.version;
    if (f.dataType) via.dataType = f.dataType;
    // The original's legend image shows the original server's rendering, not this one's.
    delete via.legend;
    byIndex.set(index, via);
  }
  return via;
}

/** The service that draws a (resolved) layer config, or null when config does not say. */
export function serviceOf(config: Pick<Config, "app" | "services">, cfg: LayerConfig): ServiceConfig | null {
  let id = cfg.service;
  if (!id) {
    const url = sourceUrl(cfg.source);
    try {
      id = url ? config.app.hosts[new URL(url).host]?.service : undefined;
    } catch {
      return null;
    }
  }
  return (id && config.services?.get(id)) || null;
}
