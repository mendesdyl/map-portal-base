// Where a portal begins and ends on the page. More than one portal can be on a page, so nothing of a portal
// may look for its elements in the document or react to every key: it asks its scope.

/** Marks the element that holds a whole portal; the value is the portal's id. */
export const PORTAL_ATTRIBUTE = "data-mp-portal";
/** On the portal that was last pressed or focused. Kept on the page, because it is about all its portals. */
const USED_ATTRIBUTE = "data-mp-used";

export interface Scope {
  /** The element that holds everything the portal shows, windows and dialogs included. */
  root: HTMLElement;
  /** Aborted when the portal is disposed of: give it to listeners on `window` and `document`. */
  signal: AbortSignal;
  /**
   * Whether an event seen on `window` or `document` is this portal's: it happened inside the portal, or
   * outside every portal (nothing has the focus) and this portal is the one last pressed or focused. When
   * none was, it is the first portal's.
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
  const page = root.ownerDocument;
  const used = () => {
    if (root.hasAttribute(USED_ATTRIBUTE)) return;
    for (const other of page.querySelectorAll(`[${USED_ATTRIBUTE}]`)) other.removeAttribute(USED_ATTRIBUTE);
    root.setAttribute(USED_ATTRIBUTE, "");
  };
  root.addEventListener("focusin", used, { capture: true, signal });
  root.addEventListener(
    "pointerdown",
    () => {
      used();
      // A press on plain content or the start of a drag can leave the focus, and so the keys, in another portal.
      let focused = page.activeElement;
      if (!focused?.closest(`[${PORTAL_ATTRIBUTE}]`) || root.contains(focused)) return;
      while (focused?.shadowRoot?.activeElement) focused = focused.shadowRoot.activeElement;
      (focused as HTMLElement | null)?.blur();
    },
    { capture: true, signal },
  );
  return {
    root,
    signal,
    hears(e) {
      const path = e.composedPath();
      if (path.includes(root)) return true;
      if (path.some((t) => (t as Partial<Element>).hasAttribute?.(PORTAL_ATTRIBUTE))) return false;
      const last = page.querySelector(`[${USED_ATTRIBUTE}]`) ?? page.querySelector(`[${PORTAL_ATTRIBUTE}]`);
      return last === root;
    },
    frame() {
      const { left, top, width, height } = root.getBoundingClientRect();
      return { left, top, width, height };
    },
  };
}
