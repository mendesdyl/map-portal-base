// What one layer shows of the window it is asked for. Pure.
//
// A layer without `time.window` shows one thing: the day at the window's end, or with a step shorter than a day the
// slot at its end. Every other layer gets the window as it is when its config accepts that length, and otherwise
// the nearest one it can do; then the user is told (services/windowNotices.ts).
//
// "The latest day" depends on the clock, so the clock is always given. The map works out the window of a layer when
// it draws it, and keeps it with that clock (services/activeSources.ts). Whoever speaks about the layer reads it
// there: worked out again later, it could be another window than the one on the map.
import { isSubDaily, parseStep, snapInstant } from "../core/steps";
import { instantAt, toInstant } from "../core/dates";
import type { LengthRange, TimeTemplate, When } from "../core/types";
import {
  dayWindow,
  endDay,
  firstDay,
  isSlot,
  lengthOf,
  MAX_MINUTES,
  minuteWindow,
  momentOf,
  sameWhen,
  toDayWindow,
  toMinuteWindow,
} from "./window";

/** The day or the slot at the end. */
function lastOf(time: TimeTemplate | undefined, when: When): When {
  const step = time ? parseStep(time.step) : null;
  return step && isSubDaily(step) ? minuteWindow(snapInstant(momentOf(when), step)) : dayWindow(endDay(when));
}

/**
 * What a layer shows of `when`, worked out at `at`. A layer that only takes minutes shows the last ones of a window of
 * days. The latest day ends at the newest slot of the layer's step.
 */
export function layerWindow(time: TimeTemplate | undefined, when: When, at: Date): When {
  const { day, minute } = time?.window ?? {};
  if (!day && !minute) return lastOf(time, when);
  const cut = (w: When, { min, max }: { min: number; max: number }) =>
    Math.min(max, Math.max(min, lengthOf(w)));
  let shown: When;
  if (day && (when.unit === "day" || !minute)) {
    const w = toDayWindow(when);
    shown = dayWindow(w.end, cut(w, day));
  } else {
    const w = toMinuteWindow(when, at);
    const step = when.unit === "day" && w.end === toInstant(at) ? parseStep(time?.step ?? "") : null;
    shown = minuteWindow(step ? snapInstant(w.end, step) : w.end, cut(w, minute as LengthRange));
  }
  return sameWhen(shown, when) ? when : shown;
}

const minutesIn = (w: When) => (w.unit === "day" ? w.days * MAX_MINUTES : w.minutes);

/** Whether `shown` is all of `asked`, as far as its unit can say it. */
function coversAll(asked: When, shown: When): boolean {
  // A layer of days shows the day of a slot, like every other daily layer.
  if (isSlot(asked) && shown.unit === "day" && shown.days === 1) return true;
  if (minutesIn(shown) !== minutesIn(asked)) return false;
  // As many minutes can still be other ones. The last 24 hours touch two days, and a day that goes on is not over.
  if (shown.unit === "day") return shown.days === toDayWindow(asked).days;
  return asked.unit === "minute" || shown.end === instantAt(endDay(asked), "23:59");
}

/**
 * Whether a layer with this `time` shows all that it is asked for, when `shown` is what it shows. One picture
 * of a layer that takes no window stands for its whole step: a day, a month, a year, or for a slot the day it is on
 * while no time is chosen. A layer that does not change with time leaves nothing out.
 */
export function showsAll(time: TimeTemplate | undefined, asked: When, shown: When): boolean {
  if (!time || coversAll(asked, shown)) return true;
  if (time.window) return false;
  const step = parseStep(time.step);
  if (step && isSubDaily(step)) return asked.unit === "day" && asked.days === 1;
  const months = step?.months ?? 0;
  const digits = !months ? "YYYY-MM-DD" : months % 12 ? "YYYY-MM" : "YYYY";
  const period = (day: string) => day.slice(0, digits.length);
  return period(firstDay(asked)) === period(endDay(asked));
}
