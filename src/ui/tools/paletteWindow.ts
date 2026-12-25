// Pure logic behind the palette window (no Lit, no DOM): the two range handles on the palette bar
// (position ⇄ value for linear and log scales, no crossing, keyboard steps), their accessible text,
// and a trailing debounce so a drag is not one tile request per pixel.
import type { ScaleType } from "../../core/types";
import { formatUnits, formatValue } from "./paletteBar";
import { SLIDER_STEPS, positionToValue, tidy, valueToPosition, type Bounds } from "./styleLogic";

export type Which = "min" | "max";
export type Range = [number, number];

/** Quiet period after the last change before the store (URL, tiles) is updated. */
export const COMMIT_DELAY_MS = 300;
/** Arrow key: a fifth of a percent of the bar; Shift, Page Up and Page Down: five percent. */
export const KEY_STEP = 5;
export const KEY_STEP_LARGE = 50;

/** Handle positions along the bar, 0..SLIDER_STEPS. */
export function handlePositions(range: Range, b: Bounds, scale: ScaleType): [number, number] {
  return [valueToPosition(range[0], b, scale), valueToPosition(range[1], b, scale)];
}

/** Pointer x on a track (client px) → bar position 0..SLIDER_STEPS, clamped. */
export function pointerToPosition(clientX: number, left: number, width: number): number {
  if (!(width > 0)) return 0;
  return Math.min(SLIDER_STEPS, Math.max(0, Math.round(((clientX - left) / width) * SLIDER_STEPS)));
}

/** The handle nearest a position; on a tie the one that can still move towards it. */
export function nearestHandle(pos: number, range: Range, b: Bounds, scale: ScaleType): Which {
  const [lo, hi] = handlePositions(range, b, scale);
  const dLo = Math.abs(pos - lo);
  const dHi = Math.abs(pos - hi);
  if (dLo !== dHi) return dLo < dHi ? "min" : "max";
  return pos <= lo ? "min" : "max";
}

/**
 * Move one handle to bar position `pos`. The other end keeps its exact value, and the handles can
 * never cross or meet: the moved one stops one step short of the other.
 */
export function moveHandle(which: Which, pos: number, range: Range, b: Bounds, scale: ScaleType): Range {
  const [loPos, hiPos] = handlePositions(range, b, scale);
  const p = Math.round(pos);
  const next =
    which === "min"
      ? tidy(positionToValue(Math.max(0, Math.min(p, hiPos - 1)), b, scale))
      : tidy(positionToValue(Math.min(SLIDER_STEPS, Math.max(p, loPos + 1)), b, scale));
  const out: Range = which === "min" ? [next, range[1]] : [range[0], next];
  // Rounding to a readable number, or a bar too short for another step, must not close the range.
  return out[0] < out[1] ? out : range;
}

const STEP_KEYS: Readonly<Record<string, number>> = {
  ArrowRight: 1,
  ArrowUp: 1,
  ArrowLeft: -1,
  ArrowDown: -1,
};

/** The range after a key press on a handle, or null when the key is not one the handle uses. */
export function keyHandle(
  which: Which,
  key: string,
  shift: boolean,
  range: Range,
  b: Bounds,
  scale: ScaleType,
): Range | null {
  const [loPos, hiPos] = handlePositions(range, b, scale);
  const cur = which === "min" ? loPos : hiPos;
  let target: number;
  if (key in STEP_KEYS) target = cur + (STEP_KEYS[key] as number) * (shift ? KEY_STEP_LARGE : KEY_STEP);
  else if (key === "PageUp") target = cur + KEY_STEP_LARGE;
  else if (key === "PageDown") target = cur - KEY_STEP_LARGE;
  else if (key === "Home") target = which === "min" ? 0 : loPos + 1;
  else if (key === "End") target = which === "min" ? hiPos - 1 : SLIDER_STEPS;
  else return null;
  return moveHandle(which, target, range, b, scale);
}

/** What a screen reader says for a handle: "271 K". */
export function valueText(v: number, units: string | undefined): string {
  const u = formatUnits(units);
  return u ? `${formatValue(v)} ${u}` : formatValue(v);
}

export interface HandleAria {
  label: string;
  min: number;
  max: number;
  now: number;
  text: string;
}

/** aria-value* for a handle: it spans from its bound to the other handle, since they cannot cross. */
export function handleAria(
  which: Which,
  range: Range,
  b: Bounds,
  scale: ScaleType,
  units?: string,
): HandleAria {
  const lo = positionToValue(0, b, scale);
  const hi = positionToValue(SLIDER_STEPS, b, scale);
  const now = which === "min" ? range[0] : range[1];
  return {
    label: which === "min" ? "Minimum" : "Maximum",
    min: which === "min" ? lo : range[0],
    max: which === "min" ? range[1] : hi,
    now,
    text: valueText(now, units),
  };
}

/** The value range the bar covers, end to end (the log floor applies on a log scale). */
export function trackRange(b: Bounds, scale: ScaleType): Range {
  return [positionToValue(0, b, scale), positionToValue(SLIDER_STEPS, b, scale)];
}

export interface Debounced<A extends unknown[]> {
  (...args: A): void;
  /** Run now with the latest arguments, if a call is waiting. */
  flush(): void;
  /** Drop a waiting call. */
  cancel(): void;
  pending(): boolean;
}

/** Trailing debounce: `fn` runs once, `ms` after the last call, with that call's arguments. */
export function debounce<A extends unknown[]>(fn: (...args: A) => void, ms: number): Debounced<A> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let last: A | null = null;
  const run = () => {
    timer = null;
    const args = last;
    last = null;
    if (args) fn(...args);
  };
  const d = ((...args: A) => {
    last = args;
    if (timer) clearTimeout(timer);
    timer = setTimeout(run, ms);
  }) as Debounced<A>;
  d.flush = () => {
    if (!timer) return;
    clearTimeout(timer);
    run();
  };
  d.cancel = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    last = null;
  };
  d.pending = () => timer !== null;
  return d;
}
