// The "have they seen the tour" flag of one portal, and what connects the Help button, the first-visit
// prompt and the tour. In the browser's storage only; never in the URL.
import { hasFlag, setFlag, type FlagStorage } from "./flags";

export const TOUR_SEEN_KEY = "mp.tour.v1";

export interface TourState {
  seen(): boolean;
  /** Remember that the tour was started, skipped or dismissed, and tell the prompt to go away. */
  markSeen(): void;
  onSeen(fn: () => void): () => void;
  /** Ask the tour to start (the Help button and the prompt call this). */
  start(): void;
  onStart(fn: () => void): () => void;
}

export function createTourState(storage: FlagStorage | null): TourState {
  const seenFns = new Set<() => void>();
  const startFns = new Set<() => void>();
  const on = (fns: Set<() => void>) => (fn: () => void) => {
    fns.add(fn);
    return () => void fns.delete(fn);
  };
  let marked = false; // the browser may refuse to store the flag
  return {
    seen: () => marked || hasFlag(storage, TOUR_SEEN_KEY),
    markSeen() {
      marked = true;
      setFlag(storage, TOUR_SEEN_KEY);
      [...seenFns].forEach((f) => f());
    },
    onSeen: on(seenFns),
    start: () => [...startFns].forEach((f) => f()),
    onStart: on(startFns),
  };
}
