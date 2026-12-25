// How a layer with values is painted: its palette, colour range, scale and crop, from the instance's overrides
// and the layer's config. Pure.
import { clampCrop, type Crop } from "./crop";
import type { LayerConfig, LayerInstance, ScaleType } from "./types";

export interface EffectiveStyle {
  palette: string;
  range: [number, number];
  scale: ScaleType;
}

/** Effective palette / range / scale: instance overrides, else the layer's config defaults. */
export function effectiveStyle(cfg: LayerConfig, inst: LayerInstance): EffectiveStyle {
  const s = cfg.style;
  return {
    palette: inst.palette ?? s?.palette ?? "",
    range: inst.range ?? [s?.min ?? 0, s?.max ?? 1],
    scale: inst.scale ?? s?.scale ?? "linear",
  };
}

/**
 * The crop window in force for an instance, or null: only a window that lies inside the colour range and is
 * narrower than it. Values can be left out only where we paint the pixels ourselves (`SourceTraits.repainted`).
 */
export function activeCrop(cfg: LayerConfig, inst: LayerInstance, repainted: boolean): Crop | null {
  if (!inst.crop || !repainted) return null;
  return clampCrop(inst.crop, effectiveStyle(cfg, inst).range);
}
