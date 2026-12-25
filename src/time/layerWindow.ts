// What one layer shows of the window it is asked for. Pure.
//
// A layer without `time.window` shows one thing: the day at the window's end, or with a step shorter than a day the
// slot at its end. Every other layer gets the window as it is when its config accepts that length, and otherwise
// the nearest one it can do; then `exact` is false and the user is told (services/windowNotices.ts).
import { isSubDaily, parseStep, snapInstant, timeTemplate } from "../core/steps";
import { toInstant } from "../core/dates";
import type { AppState, LayerInstance, LayerSource, LengthRange, TimeTemplate, When } from "../core/types";
import {
  dayWindow,
  endDay,
  isSlot,
  lengthOf,
  MAX_MINUTES,
  minuteWindow,
  momentOf,
  sameWhen,
  toDayWindow,
  toMinuteWindow,
} from "./window";

export interface LayerWindow {
  when: When;
  /** False when the layer cannot do the length that was asked for. */
  exact: boolean;
}

/** The day or the slot at the end. */
function lastOf(time: TimeTemplate | undefined, when: When): When {
  const step = time ? parseStep(time.step) : null;
  return step && isSubDaily(step) ? minuteWindow(snapInstant(momentOf(when), step)) : dayWindow(endDay(when));
}

const minutesIn = (w: When) => (w.unit === "day" ? w.days * MAX_MINUTES : w.minutes);

/**
 * A layer that only takes minutes shows the last ones of a window of days. The latest day ends at the newest slot of
 * the layer's step, so everything that asks within that step (the map, a click, the legend) means the same window.
 */
export function layerWindow(time: TimeTemplate | undefined, when: When, now: Date = new Date()): LayerWindow {
  const { day, minute } = time?.window ?? {};
  if (!day && !minute) return { when: lastOf(time, when), exact: true };
  const cut = (w: When, { min, max }: { min: number; max: number }) =>
    Math.min(max, Math.max(min, lengthOf(w)));
  let shown: When;
  if (day && (when.unit === "day" || !minute)) {
    const w = toDayWindow(when);
    shown = dayWindow(w.end, cut(w, day));
  } else {
    const w = toMinuteWindow(when, now);
    const step = when.unit === "day" && w.end === toInstant(now) ? parseStep(time?.step ?? "") : null;
    shown = minuteWindow(step ? snapInstant(w.end, step) : w.end, cut(w, minute as LengthRange));
  }
  if (sameWhen(shown, when)) return { when, exact: true };
  // A layer of days shows the day of a slot, like every other daily layer.
  const oneDay = isSlot(when) && shown.unit === "day" && shown.days === 1;
  // The last 24 hours touch two days, so one day is as long but leaves out a part.
  const allDays = shown.unit === "minute" || shown.days === toDayWindow(when).days;
  return { when: shown, exact: oneDay || (allDays && minutesIn(shown) === minutesIn(when)) };
}

/** What a layer on the map shows: of its own window when it is pinned to one, else of the portal's. */
export const shownWindow = (
  source: LayerSource,
  inst: Pick<LayerInstance, "when">,
  state: Pick<AppState, "when">,
  now?: Date,
): LayerWindow => layerWindow(timeTemplate(source), inst.when ?? state.when, now);
