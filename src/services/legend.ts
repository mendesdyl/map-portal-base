// Legend image URL per layer instance. A source family may register a builder (e.g. one that adds
// palette and range to the request); the default is the config's legend URL as-is. A family may also register a
// caption (e.g. the product file name shown under the colour bar).
import type { AppConfig, AppState, LayerConfig, LayerInstance, LayerSource } from "../core/types";

export type LegendBuilder = (
  cfg: LayerConfig,
  inst: LayerInstance,
  state: AppState,
  app: AppConfig,
) => string | null;
export type LegendCaption = (cfg: LayerConfig, inst: LayerInstance, state: AppState) => string | null;

const builders = new Map<LayerSource["type"], LegendBuilder>();
const captions = new Map<LayerSource["type"], LegendCaption>();

export function registerLegendBuilder(type: LayerSource["type"], b: LegendBuilder): void {
  builders.set(type, b);
}

export function registerLegendCaption(type: LayerSource["type"], c: LegendCaption): void {
  captions.set(type, c);
}

export function legendUrl(
  cfg: LayerConfig,
  inst: LayerInstance,
  state: AppState,
  app: AppConfig,
): string | null {
  const b = builders.get(cfg.source.type);
  return b ? b(cfg, inst, state, app) : (cfg.legend?.url ?? null);
}

export function legendCaption(cfg: LayerConfig, inst: LayerInstance, state: AppState): string | null {
  return captions.get(cfg.source.type)?.(cfg, inst, state) ?? null;
}
