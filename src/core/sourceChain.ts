// The services that can draw a layer, in order: the layer's own source first, then its fallbacks.
// Pure: the map decides when to move on (map/fallback.ts), the UI reads which one is in use.
import { layerWindow } from "../time/layerWindow";
import { endDay, firstDay } from "../time/window";
import { timeTemplate } from "./steps";
import type { Config, LayerConfig, LayerFallback, LayerSource, ServiceConfig, When } from "./types";

/** URL that identifies a source's host, whatever the source family calls it. */
export function sourceUrl(source: LayerSource): string | null {
  if ("url" in source && source.url) return source.url;
  return "origin" in source ? (source.origin ?? null) : null;
}

/** Number of services that can draw the layer (at least 1). */
export function chainLength(cfg: LayerConfig): number {
  return 1 + (cfg.fallbacks?.length ?? 0);
}

/** The fallback at a chain position; null for position 0 (the layer's own source). */
export function fallbackAt(cfg: LayerConfig, index: number): LayerFallback | null {
  return index > 0 ? (cfg.fallbacks?.[index - 1] ?? null) : null;
}

/**
 * True when the service at `index` has a day of what it would show of `when`, asked at `at`. The layer's own source is
 * always worth asking.
 */
export function covers(cfg: LayerConfig, index: number, when: When, at: Date): boolean {
  const f = fallbackAt(cfg, index);
  if (!f) return index === 0;
  const shown = layerWindow(timeTemplate(f.source), when, at);
  return (!f.start || endDay(shown) >= f.start) && (!f.end || firstDay(shown) <= f.end);
}

/** The next chain position after `index` that covers the window, or null when there is none. */
export function nextIndex(cfg: LayerConfig, index: number, when: When, at: Date): number | null {
  for (let i = index + 1; i < chainLength(cfg); i++) if (covers(cfg, i, when, at)) return i;
  return null;
}

/** Pure cache by config object: every portal loads its own, so nothing is shared between them. */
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
