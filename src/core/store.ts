// Minimal typed store: one immutable state object, replaced on every update.
// Subscribers get (next, prev) and compare the slices they care about.

export type Listener<S> = (next: S, prev: S) => void;

export interface Store<S> {
  get(): S;
  /**
   * Replace the state with the result of fn. No-op (no notification) when fn returns the same object. An update that
   * a listener makes counts at once, and everybody hears of it after the one it answers: nobody ends on an old state.
   * What a listener throws goes to `onError`, or else comes out of the update that started it, once everybody has heard
   * everything. Listeners that keep correcting each other are stopped, also with an error.
   */
  update(fn: (s: S) => S): void;
  subscribe(listener: Listener<S>): () => void;
}

/** After this many changes for one update its listeners are not answering any more but correcting each other. */
const MAX_CHANGES = 1000;

/** `onError` gets each error of a listener, so that whoever made the change need not catch those of others. */
export function createStore<S>(initial: S, onError?: (e: unknown) => void): Store<S> {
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
      const errors: unknown[] = [];
      let told = 0;
      for (let change = untold.shift(); change; change = untold.shift()) {
        if (++told > MAX_CHANGES) {
          untold.length = 0;
          errors.unshift(
            new Error(
              `Stopped after ${MAX_CHANGES} changes: listeners of the store keep changing it in turn.`,
            ),
          );
          break;
        }
        for (const l of [...listeners]) {
          try {
            l(...change);
          } catch (e) {
            errors.push(e);
          }
        }
      }
      telling = false;
      if (onError) return errors.forEach((e) => onError(e));
      if (errors.length > 1) {
        const texts = errors.map((e) => (e instanceof Error ? e.message : String(e)));
        throw new AggregateError(errors, `${errors.length} errors in listeners: ${texts.join("; ")}`);
      }
      if (errors.length) throw errors[0];
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
