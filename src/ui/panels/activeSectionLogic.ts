// Pure helpers for the "On the map" section: the list is top-first (the reverse of draw order, which
// is bottom-first in AppState.layers), and its open/closed preference lives in localStorage.

export const ACTIVE_OPEN_KEY = "mp.activeSection.open";

/** `layers` reversed for display (top of the map first), each with its draw index. */
export function displayOrder<T>(layers: readonly T[]): { item: T; drawIndex: number }[] {
  return layers.map((item, drawIndex) => ({ item, drawIndex })).reverse();
}

/** Draw index (bottom-first) of the row at `displayIndex` (top-first) in a list of `n`. */
export function drawIndexOf(n: number, displayIndex: number): number {
  return n - 1 - displayIndex;
}

/** New draw index for Alt+ArrowUp (towards the top of the map) or Alt+ArrowDown, clamped to the list. */
export function altMoveTarget(n: number, drawIndex: number, key: string): number | null {
  if (key !== "ArrowUp" && key !== "ArrowDown") return null;
  const to = drawIndex + (key === "ArrowUp" ? 1 : -1);
  return to < 0 || to > n - 1 ? drawIndex : to;
}

/** The saved open state, else the config default. Anything but "1" / "0" is ignored. */
export function resolveOpen(saved: string | null, fallback: boolean): boolean {
  return saved === "1" ? true : saved === "0" ? false : fallback;
}

/** max-block-size for the expanded list: a fraction of the drawer's own maximum height. */
export function listMaxHeightCss(fraction: number): string {
  return `calc(var(--mp-panel-max-h, 60cqh) * ${Math.round(fraction * 1000) / 1000})`;
}
