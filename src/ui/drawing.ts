// Elements that a feature brings into the shell: a panel, or the control for the time.

interface Drawn extends HTMLElement {
  /** Where a Lit element starts to draw. */
  scheduleUpdate?: () => unknown;
}

/** Calls `fn` for every element in `el`, also in what its parts draw. */
function eachPart(el: Element, fn: (part: Element) => void): void {
  for (const side of [el, el.shadowRoot])
    for (const part of side?.querySelectorAll("*") ?? []) {
      fn(part);
      if (part.shadowRoot) eachPart(part, fn);
    }
}

/**
 * Calls `failed` when `el` or a part in it cannot draw itself, now or later, and lets that one be from then on. A Lit
 * element draws itself again whenever it likes, and an error in that ends up in the browser's console by itself, with
 * whatever address it quotes. So this listens in where Lit starts to draw, for the element and for the parts in it:
 * they draw themselves after what holds them. Other elements only have `updateComplete`.
 */
export function hearErrors(el: Drawn, failed: (e: unknown) => void): void {
  const heard = new WeakSet<Element>();
  const hear = (part: Drawn) => {
    const draw = part.scheduleUpdate;
    if (typeof draw !== "function" || heard.has(part)) return;
    heard.add(part);
    let broken = false;
    const stop = (e: unknown) => {
      broken = true;
      failed(e);
    };
    const drew = () => eachPart(part, (inner) => hear(inner as Drawn));
    part.scheduleUpdate = () => {
      if (broken) return;
      try {
        const done = draw.call(part);
        if (done instanceof Promise) return done.then(drew, stop);
        drew();
      } catch (e) {
        stop(e);
      }
    };
  };
  hear(el);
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
