// "Outside the range": what a gridded layer draws below the colour range minimum and above its
// maximum. Pure helpers shared by the URL codec and the painting of layers.
import type { LayerConfig, LayerInstance, OutsideMode, OutsideRange } from "./types";

export const OUTSIDE_MODES: readonly OutsideMode[] = ["default", "extend", "transparent"];

/** The layer's configured default (`style.outside`), missing sides = server default. */
export function configOutside(cfg: LayerConfig | undefined): OutsideRange {
  const o = cfg?.style?.outside;
  return { below: o?.below ?? "default", above: o?.above ?? "default" };
}

/** Instance setting, else the layer's config default. */
export function effectiveOutside(
  cfg: LayerConfig | undefined,
  inst: Pick<LayerInstance, "outside">,
): OutsideRange {
  return inst.outside ?? configOutside(cfg);
}

export const sameOutside = (a: OutsideRange, b: OutsideRange): boolean =>
  a.below === b.below && a.above === b.above;

const LETTER: Readonly<Record<OutsideMode, string>> = { default: "d", extend: "e", transparent: "t" };
const MODE_OF: ReadonlyMap<string, OutsideMode> = new Map<string, OutsideMode>(
  Object.entries(LETTER).map(([m, l]) => [l, m as OutsideMode]),
);

/** URL form: two letters, below then above. d = server default, e = extend, t = transparent ("te" = transparent below, extend above). */
export function encodeOutside(o: OutsideRange): string {
  return LETTER[o.below] + LETTER[o.above];
}

export function decodeOutside(v: string): OutsideRange | null {
  const below = MODE_OF.get(v[0] ?? "");
  const above = MODE_OF.get(v[1] ?? "");
  return v.length === 2 && below && above ? { below, above } : null;
}
