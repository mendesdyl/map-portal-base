// How a layer with values is painted: its palette, colour range, scale and crop, from the instance's overrides
// and the layer's config. Pure.
import { clampCrop, type Crop } from "./crop";
import { isRepainted } from "./sourceChain";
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
 * True when the layer can leave out or extend values outside its range, which cropping needs too: we paint its
 * pixels ourselves. The UI hides those controls when this is false.
 */
export function supportsOutsideRange(cfg: LayerConfig): boolean {
  return isRepainted(cfg.source);
}

/**
 * The crop window in force for an instance, or null: only a window that lies inside the colour range and is
 * narrower than it.
 */
export function activeCrop(cfg: LayerConfig, inst: LayerInstance): Crop | null {
  if (!inst.crop || !supportsOutsideRange(cfg)) return null;
  return clampCrop(inst.crop, effectiveStyle(cfg, inst).range);
}
