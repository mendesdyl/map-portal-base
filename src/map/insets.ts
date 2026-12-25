// Pure maths for "fit the view into the part of the map that nothing floats over". No OL, no DOM.
// The UI publishes the rectangles it covers the map with; this turns them into OL fit padding.

/** A rectangle in viewport pixels. */
export interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Padding in OL order: top, right, bottom, left. */
export type Insets = [number, number, number, number];

export interface InsetOptions {
  /** Extra clear space on every side, px. */
  margin?: number;
  /** Largest share of each axis the padding may take, so a usable area always remains. */
  maxShare?: number;
}

/** Key under which the UI stores a `() => Rect[]` on the OL map. */
export const COVERS_KEY = "mp:covers";

const area = (r: Rect) => Math.max(0, r.right - r.left) * Math.max(0, r.bottom - r.top);

/**
 * Padding that keeps a fitted target clear of `covers` (floating UI), inside `map`.
 * Each covering rect blocks the one side it is cheapest to give up (the smallest strip of the
 * map it would hide if the map were cut back to its edge), so a drawer blocks the left, the date
 * bar the bottom. Rects that don't overlap the map are ignored. Padding on an axis is capped to
 * `maxShare` of that axis (default 60%).
 */
export function insetsFor(map: Rect, covers: Rect[], opts: InsetOptions = {}): Insets {
  const margin = opts.margin ?? 24;
  const maxShare = opts.maxShare ?? 0.6;
  const blocked = [0, 0, 0, 0]; // top, right, bottom, left
  for (const c of covers) {
    const r: Rect = {
      left: Math.max(c.left, map.left),
      top: Math.max(c.top, map.top),
      right: Math.min(c.right, map.right),
      bottom: Math.min(c.bottom, map.bottom),
    };
    if (area(r) <= 0) continue;
    const cost: Insets = [r.bottom - map.top, map.right - r.left, map.bottom - r.top, r.right - map.left];
    let side = 0;
    for (let i = 1; i < 4; i++) if ((cost[i] as number) < (cost[side] as number)) side = i;
    blocked[side] = Math.max(blocked[side] as number, cost[side] as number);
  }
  const pad = blocked.map((b) => b + margin);
  const w = map.right - map.left;
  const h = map.bottom - map.top;
  const fit = (a: number, b: number, size: number): [number, number] => {
    const cap = Math.max(0, size * maxShare);
    const sum = a + b;
    if (sum <= cap || sum === 0) return [a, b];
    const k = cap / sum;
    return [a * k, b * k];
  };
  const [top, bottom] = fit(pad[0] as number, pad[2] as number, h);
  const [left, right] = fit(pad[3] as number, pad[1] as number, w);
  return [top, right, bottom, left].map(Math.round) as Insets;
}
