// Pointer-based drag to reorder the (top-first) layer list. Works with mouse, pen and touch
// (the handle sets touch-action: none). The keyboard and the move buttons are the accessible path.

/** Insertion slot (0..n) for pointer position y, given each row's vertical midpoint, top-first. */
export function slotAt(mids: number[], y: number): number {
  let slot = 0;
  for (const m of mids) if (y > m) slot += 1;
  return slot;
}

/** Display index the dragged row ends up at when dropped into `slot` (an insertion gap). */
export function indexAfterDrop(from: number, slot: number): number {
  return slot > from ? slot - 1 : slot;
}

/** The nearest box round `el` that has more than it shows, also outside its component. */
export function scrollerOf(el: Element): HTMLElement | undefined {
  for (let p: Node | null = el; p; p = p instanceof ShadowRoot ? p.host : p.parentNode)
    if (
      p instanceof HTMLElement &&
      p.scrollHeight > p.clientHeight + 1 &&
      /auto|scroll/.test(getComputedStyle(p).overflowY)
    )
      return p;
  return undefined;
}

/** Pixels to scroll per frame when the pointer at `y` is within `zone` px of the scroller's top or bottom edge (0 elsewhere). */
export function edgeScroll(y: number, top: number, bottom: number, zone = 28, max = 14): number {
  if (y < top + zone) return -Math.ceil((max * Math.min(zone, top + zone - y)) / zone);
  if (y > bottom - zone) return Math.ceil((max * Math.min(zone, y - (bottom - zone))) / zone);
  return 0;
}

/**
 * Start dragging row `from` of `list` (its <li> children, top-first). Calls onDrop(finalDisplayIndex)
 * on release when the position changed. Marks the target row with data-drop="before|after".
 */
export function startDrag(
  e: PointerEvent,
  list: HTMLElement,
  from: number,
  onDrop: (displayIndex: number) => void,
  /** The scrolling container holding the list, if the list can be taller than its view: it scrolls while the pointer is near its edge. */
  scroller?: HTMLElement,
): void {
  if (e.button !== 0 && e.pointerType === "mouse") return;
  const handle = e.currentTarget as HTMLElement;
  const rows = [...list.children] as HTMLElement[];
  const dragged = rows[from];
  if (!dragged) return;
  e.preventDefault();
  handle.setPointerCapture(e.pointerId);
  dragged.dataset["dragging"] = "";
  let slot = from;
  let lastY = e.clientY;
  let raf = 0;

  const mark = () => {
    for (const r of rows) delete r.dataset["drop"];
    if (slot < rows.length) rows[slot]?.setAttribute("data-drop", "before");
    else rows[rows.length - 1]?.setAttribute("data-drop", "after");
  };
  const place = () => {
    const mids = rows.map((r) => {
      const b = r.getBoundingClientRect();
      return b.top + b.height / 2;
    });
    slot = slotAt(mids, lastY);
    mark();
  };
  const tick = () => {
    raf = 0;
    if (!scroller) return;
    const r = scroller.getBoundingClientRect();
    const dy = edgeScroll(lastY, r.top, r.bottom);
    if (!dy) return;
    scroller.scrollTop += dy;
    place();
    raf = requestAnimationFrame(tick);
  };
  const move = (ev: PointerEvent) => {
    lastY = ev.clientY;
    place();
    if (scroller && !raf) raf = requestAnimationFrame(tick);
  };
  const end = (ev: PointerEvent) => {
    if (raf) cancelAnimationFrame(raf);
    handle.removeEventListener("pointermove", move);
    handle.removeEventListener("pointerup", end);
    handle.removeEventListener("pointercancel", end);
    if (handle.hasPointerCapture(ev.pointerId)) handle.releasePointerCapture(ev.pointerId);
    for (const r of rows) {
      delete r.dataset["drop"];
      delete r.dataset["dragging"];
    }
    if (ev.type === "pointercancel") return;
    const to = indexAfterDrop(from, slot);
    if (to !== from) onDrop(to);
  };
  handle.addEventListener("pointermove", move);
  handle.addEventListener("pointerup", end);
  handle.addEventListener("pointercancel", end);
}
