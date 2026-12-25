// The "have they seen the tour" flag and the events that connect the Help button, the first-visit
// prompt and the tour. localStorage only; never in the URL.
import { browserStorage, hasFlag, setFlag } from "./flags";

export const TOUR_SEEN_KEY = "mp.tour.v1";
export const START_TOUR_EVENT = "mp-start-tour";
export const TOUR_SEEN_EVENT = "mp-tour-seen";

export const tourSeen = (): boolean => hasFlag(browserStorage(), TOUR_SEEN_KEY);

/** Remember that the tour was started, skipped or dismissed, and tell the prompt to go away. */
export function markTourSeen(): void {
  setFlag(browserStorage(), TOUR_SEEN_KEY);
  window.dispatchEvent(new CustomEvent(TOUR_SEEN_EVENT));
}

/** Ask the tour to start (the Help button and the prompt call this). */
export function startTour(): void {
  window.dispatchEvent(new CustomEvent(START_TOUR_EVENT));
}
