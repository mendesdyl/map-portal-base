// Asking with an end to it: a service that stays silent must become an answer ("it did not answer") some day.
import type { AppConfig } from "../core/types";
import { NoKey } from "./serviceKeys";

/** How long a service may stay silent before it counts as not answering. */
export const REQUEST_LIMIT_MS = 15_000;
/** The same as a portal's app.json sets it. */
export const silenceLimit = (app: Pick<AppConfig, "fallback">) => app.fallback?.timeoutMs ?? REQUEST_LIMIT_MS;

export interface Limit {
  /** Aborted when the time is over or the outer signal aborts: pass it to `fetch`. */
  signal: AbortSignal;
  /** `work`, or a rejection as soon as `signal` aborts, whether or not the work listens to it. */
  race<T>(work: Promise<T>): Promise<T>;
  /** Something came: the clock starts again. */
  restart(): void;
  /** Stops the clock. */
  end(): void;
}

/** Starts the clock. Call `end()` when the work is done; `race()` does that too. */
export function startLimit(ms: number, outer?: AbortSignal): Limit {
  const own = new AbortController();
  const start = () =>
    setTimeout(() => own.abort(new DOMException(`nothing within ${ms / 1000} s`, "TimeoutError")), ms);
  let timer = start();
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
    restart() {
      if (signal.aborted) return;
      clearTimeout(timer);
      timer = start();
    },
    end,
    race: (work) => untilAborted(signal, work).finally(end),
  };
}

/** `work`, or a rejection as soon as `signal` aborts. */
const untilAborted = <T>(signal: AbortSignal, work: Promise<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    const stop = () => reject(signal.reason);
    if (signal.aborted) stop();
    else signal.addEventListener("abort", stop, { once: true });
    work.then(resolve, reject);
  });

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

/** Nothing came in time. That does not say that a file is missing. */
export const isSilence = (e: unknown) => (e as Error | null)?.name === "TimeoutError";

export interface Fetched {
  res: Response;
  /** All that comes with a good answer. Has to be asked for at once: the clock runs. */
  bytes(): Promise<Uint8Array<ArrayBuffer>>;
}

/**
 * `fetch` for files and lists: it may take as long as it likes while something keeps coming, and rejects when nothing
 * came for `ms`. Nothing is read of an answer that is an error.
 */
export async function fetchWithin(ms: number, url: string, outer?: AbortSignal): Promise<Fetched> {
  outer?.throwIfAborted();
  const limit = startLimit(ms, outer);
  const { signal } = limit;
  try {
    const res = await untilAborted(signal, fetch(url, { signal }));
    if (res.ok) limit.restart();
    else {
      limit.end();
      res.body?.cancel().catch(() => {});
    }
    const read = async () => {
      const parts: Uint8Array<ArrayBuffer>[] = [];
      const reader = res.ok ? res.body?.getReader() : undefined;
      for (let next = await reader?.read(); next && !next.done; next = await reader?.read()) {
        limit.restart();
        parts.push(next.value);
      }
      return new Uint8Array(await new Blob(parts).arrayBuffer());
    };
    return { res, bytes: () => limit.race(read()) };
  } catch (e) {
    limit.end();
    throw e;
  }
}

/** Why there is no answer, in words that follow the name of what was asked. */
export function whyNoAnswer(e: unknown): string {
  if (e instanceof NoKey) return "the service needs your own key";
  const detail = e instanceof Error ? e.message : String(e ?? "");
  return `the service did not answer${detail ? ` (${detail})` : ""}`;
}
