// Elements that a feature brings into the shell: a panel, or the control for the time.

interface Drawn extends HTMLElement {
  /** Where a Lit element starts to draw. */
  scheduleUpdate?: () => unknown;
}

/**
 * Calls `failed` when `el` cannot draw itself, now or later, and lets it be from then on. A Lit element draws itself
 * again whenever it likes, and an error in that ends up in the browser's console by itself, with whatever address it
 * quotes. So this listens in where Lit starts to draw. Other elements only have `updateComplete`.
 */
export function hearErrors(el: Drawn, failed: (e: unknown) => void): void {
  const draw = el.scheduleUpdate;
  if (typeof draw !== "function") return;
  let broken = false;
  const stop = (e: unknown) => {
    broken = true;
    failed(e);
  };
  el.scheduleUpdate = () => {
    if (broken) return;
    try {
      const done = draw.call(el);
      return done instanceof Promise ? done.catch(stop) : done;
    } catch (e) {
      stop(e);
    }
  };
}

/** Gets the code of an element. Rejects when that fails, or when it does not define the element. */
export async function loadElement({
  tag,
  load,
}: {
  tag: string;
  load?: () => Promise<unknown>;
}): Promise<void> {
  await load?.();
  if (!customElements.get(tag)) throw new Error(`there is no element <${tag}>`);
}
