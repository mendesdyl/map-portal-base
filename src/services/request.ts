// Asking with an end to it: a service that stays silent must become an answer ("it did not answer") some day.
import { NoKey } from "./serviceKeys";

/** How long a service may stay silent before it counts as not answering. */
export const REQUEST_LIMIT_MS = 15_000;

export interface Limit {
  /** Aborted when the time is over or the outer signal aborts: pass it to `fetch`. */
  signal: AbortSignal;
  /** `work`, or a rejection as soon as `signal` aborts, whether or not the work listens to it. */
  race<T>(work: Promise<T>): Promise<T>;
  /** Stops the clock. */
  end(): void;
}

/** Starts the clock. Call `end()` when the work is done; `race()` does that too. */
export function startLimit(ms: number, outer?: AbortSignal): Limit {
  const own = new AbortController();
  const timer = setTimeout(
    () => own.abort(new DOMException(`nothing within ${ms / 1000} s`, "TimeoutError")),
    ms,
  );
  const onOuter = () => {
    clearTimeout(timer);
    own.abort(outer?.reason);
  };
  const end = () => {
    clearTimeout(timer);
    outer?.removeEventListener("abort", onOuter);
  };
  if (outer?.aborted) onOuter();
  else outer?.addEventListener("abort", onOuter, { once: true });
  const { signal } = own;
  return {
    signal,
    end,
    race: (work) =>
      new Promise((resolve, reject) => {
        const stop = () => reject(signal.reason);
        if (signal.aborted) stop();
        else signal.addEventListener("abort", stop, { once: true });
        work.then(resolve, reject);
      }).finally(end) as typeof work,
  };
}

/** Does `work` within `ms`. Rejects when the time is over, or with the reason of `outer` when that aborts. */
export async function within<T>(
  ms: number,
  outer: AbortSignal | undefined,
  work: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  outer?.throwIfAborted();
  const limit = startLimit(ms, outer);
  try {
    return await limit.race(work(limit.signal));
  } finally {
    limit.end();
  }
}

/** Why there is no answer, in words that follow the name of what was asked. */
export function whyNoAnswer(e: unknown): string {
  if (e instanceof NoKey) return "the service needs your own key";
  const detail = e instanceof Error ? e.message : String(e ?? "");
  return `the service did not answer${detail ? ` (${detail})` : ""}`;
}
