// Minimal typed store: one immutable state object, replaced on every update.
// Subscribers get (next, prev) and compare the slices they care about.

export type Listener<S> = (next: S, prev: S) => void;

export interface Store<S> {
  get(): S;
  /**
   * Replace the state with the result of fn. No-op (no notification) when fn returns the same object. An update that
   * a listener makes counts at once, and everybody hears of it after the one it answers: nobody ends on an old state.
   */
  update(fn: (s: S) => S): void;
  subscribe(listener: Listener<S>): () => void;
}

export function createStore<S>(initial: S): Store<S> {
  let state = initial;
  const listeners = new Set<Listener<S>>();
  const untold: [next: S, prev: S][] = [];
  let telling = false;
  return {
    get: () => state,
    update(fn) {
      const prev = state;
      const next = fn(prev);
      if (next === prev) return;
      state = next;
      untold.push([next, prev]);
      if (telling) return;
      telling = true;
      try {
        for (let change = untold.shift(); change; change = untold.shift())
          for (const l of [...listeners]) l(...change);
      } finally {
        telling = false;
        untold.length = 0;
      }
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
