// The portal's own size, for what CSS cannot decide. Never the window's: a portal can be a small part of a page.
import { unsafeCSS } from "lit";
import type { Scope } from "../../services/scope";

/** Up to this width a portal has one column. The same number as in the styles: "@container (max-width: 720px)". */
export const NARROW_PX = 720;

/**
 * For "@container ${LOW}": a portal with too little height for a panel with parts that scroll by themselves, so there the
 * whole panel scrolls. The layer list and "On the map" need about 80 px each, besides their titles and the search field.
 */
export const LOW = unsafeCSS("(max-height: 500px)");

/** A portal that is not laid out yet (its tab is hidden) has no width; then the window's is the most it can get. */
export const isNarrow = (scope: Pick<Scope, "frame">): boolean =>
  (scope.frame().width || window.innerWidth) <= NARROW_PX;

/** Calls `fn` with the portal's height in px, now and whenever it changes. Returns what stops that. */
export function watchHeight(scope: Pick<Scope, "root" | "frame">, fn: (height: number) => void): () => void {
  let last = scope.frame().height;
  fn(last);
  const watch = new ResizeObserver(() => {
    const { height } = scope.frame();
    if (height !== last) fn((last = height));
  });
  watch.observe(scope.root);
  return () => watch.disconnect();
}
