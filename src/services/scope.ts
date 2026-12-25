// Where a portal begins and ends on the page. More than one portal can be on a page, so nothing of a portal
// may look for its elements in the document or react to every key: it asks its scope.

/** Marks the element that holds a whole portal; the value is the portal's id. */
export const PORTAL_ATTRIBUTE = "data-mp-portal";

export interface Scope {
  /** The element that holds everything the portal shows, windows and dialogs included. */
  root: HTMLElement;
  /** Aborted when the portal is disposed of: give it to listeners on `window` and `document`. */
  signal: AbortSignal;
  /**
   * Whether an event seen on `window` or `document` is this portal's: it happened inside the portal, or
   * outside every portal (nothing has the focus) and this is the first portal on the page.
   */
  hears(e: Event): boolean;
  /**
   * The portal's box in the window. A fixed position inside the portal counts from its corner, so what is
   * placed beside something (a menu, a tooltip) subtracts `left` and `top`, and stays within `width` and
   * `height`.
   */
  frame(): Frame;
}

export interface Frame {
  left: number;
  top: number;
  width: number;
  height: number;
}

export function createScope(root: HTMLElement, signal: AbortSignal): Scope {
  return {
    root,
    signal,
    hears(e) {
      const path = e.composedPath();
      if (path.includes(root)) return true;
      if (path.some((t) => (t as Partial<Element>).hasAttribute?.(PORTAL_ATTRIBUTE))) return false;
      return root.ownerDocument.querySelector(`[${PORTAL_ATTRIBUTE}]`) === root;
    },
    frame() {
      const { left, top, width, height } = root.getBoundingClientRect();
      return { left, top, width, height };
    },
  };
}
