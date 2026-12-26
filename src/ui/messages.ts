// The order of the messages on the map. Pure; mp-status.ts shows them.
//
// They stand in the order in which they came, so a new one moves none of the others. Only where they do not all fit
// and have to scroll do failures go first. While somebody is on a message, with the focus or the pointer, nothing on
// the list changes places, and what comes goes beside it. roomKeeper.ts keeps the one under the pointer where it is.
import type { StatusEntry } from "../services/status";

export interface Line {
  readonly e: StatusEntry;
  /** It has gone. Its element stays, unseen: taking it out could move the one with the focus, which would lose it. */
  readonly gone: boolean;
}

/** Somebody is on a message. */
export interface Hold {
  readonly id: number;
  /** The list as it was when they came upon it. */
  readonly lines: readonly Line[];
}

export interface Place {
  /** They do not all fit: the list scrolls. */
  crowded: boolean;
  /** The end of the list keeps its place on the page, not its start. */
  up: boolean;
}

/** Says something and goes away by itself. */
export const brief = (e: StatusEntry) => e.level !== "error" && !e.action;

const rank = (e: StatusEntry) => (e.level === "error" ? 0 : brief(e) ? 2 : 1);

export function arrange(said: readonly StatusEntry[], { crowded, up }: Place, hold: Hold | null): Line[] {
  const now = (crowded ? [...said].sort((a, b) => rank(a) - rank(b)) : said).map((e) => ({ e, gone: false }));
  if (!hold) return now;
  const known = hold.lines.map(({ e }) => ({ e, gone: !said.some((s) => s.id === e.id) }));
  const fresh = now.filter(({ e }) => !known.some((l) => l.e.id === e.id));
  // Where they scroll, a failure at the far end would not be seen.
  const near = fresh.filter(({ e }) => crowded && e.level === "error");
  const far = fresh.filter((l) => !near.includes(l));
  const at = known.findIndex((l) => l.e.id === hold.id) + (up ? 0 : 1);
  return [...(up ? far : []), ...known.slice(0, at), ...near, ...known.slice(at), ...(up ? [] : far)];
}
