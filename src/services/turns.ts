// Asking a server again that did not answer: after growing pauses, not too often, and never before the time that the
// server gave itself. Pure but for the clock. src/map/areaLoads.ts uses it for the features of a layer.

/** How long to wait after each failure in a row, in ms. After one more failure it is over. */
export const PAUSES_MS: readonly number[] = [1000, 2000, 4000, 8000];
/** Between two repeats at the same server, whichever layers they are for. */
export const GAP_MS = 1000;
/** A server that asks for more than this is asked again after it. */
const LONGEST_HOLD_MS = 24 * 3_600_000;

/** What one portal knows about the servers that failed. */
export interface Turns {
  /** The server of `url` asked to be left alone for `ms`. */
  hold(url: string, ms: number): void;
  /** Until when, by the clock. In the past when it asked for nothing. */
  heldUntil(url: string): number;
  /** Takes the next turn to repeat a request there, not before `pause` ms from now. Gives the time of it. */
  next(url: string, pause: number): number;
}

const serverOf = (url: string) => {
  try {
    return new URL(url).host;
  } catch {
    return ""; // an address on this site
  }
};

export function createTurns(): Turns {
  const held = new Map<string, number>();
  const taken = new Map<string, number>();
  const heldUntil = (url: string) => held.get(serverOf(url)) ?? 0;
  return {
    heldUntil,
    hold(url, ms) {
      const until = Date.now() + Math.min(ms, LONGEST_HOLD_MS);
      if (until > heldUntil(url)) held.set(serverOf(url), until);
    },
    next(url, pause) {
      const server = serverOf(url);
      const at = Math.max(Date.now() + pause, heldUntil(url), (taken.get(server) ?? 0) + GAP_MS);
      taken.set(server, at);
      return at;
    },
  };
}

/** What `Retry-After` asks for, in ms: a number of seconds or a date. 0 when it asks for nothing. */
export function retryAfter(headers: Headers): number {
  const said = headers.get("retry-after")?.trim() ?? "";
  const ms = /^\d+$/.test(said) ? Number(said) * 1000 : Date.parse(said) - Date.now();
  return ms > 0 ? ms : 0;
}

/** False when asking again cannot help: the server says that the request is wrong, or not allowed. */
export const mayPass = (status: number | undefined): boolean =>
  !status || status >= 500 || status === 408 || status === 429;
