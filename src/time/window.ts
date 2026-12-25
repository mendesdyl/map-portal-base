// What can be done with a window of time (`When`). Pure, all UTC.
//
// - A day window is whole calendar days; `end` is the last one.
// - A minute window is the `minutes` up to and including `end`. The moment it starts from is not in it, so two
//   windows side by side share nothing. The shortest one is a slot: the single moment that a layer with hours and
//   minutes shows.
//
// Whatever goes in, what comes out is in range: 1 to 31 days or 10 to 1440 minutes, starting no earlier than
// FIRST_DAY. A function that takes `now` also never gives a window that ends later than that.
import { addDays, addMinutes, dayOf, instantAt, latestDate, timeOf, toInstant } from "../core/dates";
import type { IsoDate, IsoInstant, IsoTime, When } from "../core/types";

export type DayWindow = Extract<When, { unit: "day" }>;
export type MinuteWindow = Extract<When, { unit: "minute" }>;

export const MAX_DAYS = 31;
export const MIN_MINUTES = 10;
export const MAX_MINUTES = 1440;
/** Years have four digits in the addresses we fill in. */
export const FIRST_DAY: IsoDate = "1000-01-01";

const MINUTE_MS = 60_000;
const DAY_MS = MAX_MINUTES * MINUTE_MS;

/** Whole, and within the limits. What is not a number counts as too small. */
const within = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.trunc(n) || 0));
const earlier = (a: string, b: string) => (a < b ? a : b);
const later = (a: string, b: string) => (a > b ? a : b);

// ---------- Making and changing ----------

/** The `days` days up to and including `end`. */
export function dayWindow(end: IsoDate, days = 1): DayWindow {
  const n = within(days, 1, MAX_DAYS);
  return { unit: "day", end: later(end, addDays(FIRST_DAY, n - 1)), days: n };
}

/** The `minutes` minutes up to and including `end`; by default one slot. */
export function minuteWindow(end: IsoInstant, minutes = MIN_MINUTES): MinuteWindow {
  const n = within(minutes, MIN_MINUTES, MAX_MINUTES);
  return { unit: "minute", end: later(end, addMinutes(instantAt(FIRST_DAY, "00:00"), n)), minutes: n };
}

/** The window itself, or the nearest one that is in range and does not end in the future. */
export function clampWindow(w: When, now: Date = new Date()): When {
  const c =
    w.unit === "day"
      ? dayWindow(earlier(w.end, latestDate(now)), w.days)
      : minuteWindow(earlier(w.end, toInstant(now)), w.minutes);
  return sameWhen(c, w) ? w : c;
}

/** Moves the window by `n` days or minutes, whichever it counts in. Its length stays. */
export function shiftWindow(w: When, n: number, now: Date = new Date()): When {
  const by = (Math.trunc(n) || 0) * (w.unit === "day" ? DAY_MS : MINUTE_MS);
  const at = Math.min(now.getTime(), Math.max(Date.parse(FIRST_DAY), Date.parse(w.end) + by));
  return moveEnd(w, toInstant(new Date(at)), now);
}

/**
 * Moves the window's end to a day or a moment; its unit and length stay. A window of minutes keeps its time of
 * day when it gets a day, and one of days takes the day of a moment.
 */
export function moveEnd(w: When, to: IsoDate | IsoInstant, now: Date = new Date()): When {
  if (w.unit === "day") return clampWindow({ ...w, end: dayOf(to) }, now);
  return clampWindow({ ...w, end: to === dayOf(to) ? instantAt(to, timeOf(w.end)) : to }, now);
}

/** Gives the window another length, in days or minutes. Its end stays, as far as the unit can say it. */
export function resizeWindow(w: When, unit: When["unit"], length: number, now: Date = new Date()): When {
  const next =
    unit === "day" ? dayWindow(endDay(w), length) : minuteWindow(toMinuteWindow(w, now).end, length);
  return clampWindow(next, now);
}

// ---------- From days to minutes and back ----------

/** The days that a window touches, so nothing of it is left out: 24 hours up to noon touch two. */
export function toDayWindow(w: When): DayWindow {
  if (w.unit === "day") return w;
  const end = dayOf(w.end);
  const first = isSlot(w) ? end : dayOf(addMinutes(w.end, 1 - w.minutes));
  return { unit: "day", end, days: first === end ? 1 : 2 };
}

/**
 * The last minutes of a window of days, as many as a window of minutes can have. A past day ends at 23:59, so one
 * day is all of that day; the latest day ends now.
 */
export function toMinuteWindow(w: When, now: Date = new Date()): MinuteWindow {
  if (w.unit === "minute") return w;
  const end = w.end >= latestDate(now) ? toInstant(now) : instantAt(w.end, "23:59");
  return { unit: "minute", end, minutes: MAX_MINUTES };
}

// ---------- Asking ----------

/** The shortest window of minutes stands for one moment, its end. */
export const isSlot = (w: When): boolean => w.unit === "minute" && w.minutes <= MIN_MINUTES;

/** The last day of the window: what a layer that shows one day shows. */
export const endDay = (w: When): IsoDate => dayOf(w.end);

/** The time of day at the end of a window of minutes. A window of days has none. */
export const endTime = (w: When): IsoTime | null => (w.unit === "minute" ? timeOf(w.end) : null);

/** The moment at the end, for a layer that shows one slot. A day says no time, so its moment is its first, 00:00. */
export const momentOf = (w: When): IsoInstant => (w.unit === "day" ? instantAt(w.end, "00:00") : w.end);

/** The first day that the window touches. */
export function firstDay(w: When): IsoDate {
  const { end, days } = toDayWindow(w);
  return addDays(end, 1 - days);
}

/** Where the window starts: 00:00 on its first day, or the moment its minutes are counted from. */
export const startOf = (w: When): IsoInstant =>
  w.unit === "day" ? instantAt(firstDay(w), "00:00") : addMinutes(w.end, -w.minutes);

/** Every day that the window touches, first to last. */
export function daysOf(w: When): IsoDate[] {
  const { end, days } = toDayWindow(w);
  return Array.from({ length: days }, (_, i) => addDays(end, i + 1 - days));
}

/** Whether the window touches the day. */
export const hasDay = (w: When, day: IsoDate): boolean => day >= firstDay(w) && day <= endDay(w);

/** Whether the moment is in the window. */
export const hasInstant = (w: When, at: IsoInstant): boolean =>
  w.unit === "day" ? hasDay(w, dayOf(at)) : at > startOf(w) && at <= w.end;

export const lengthOf = (w: When): number => (w.unit === "day" ? w.days : w.minutes);

/** Two layers without a pin of their own are the same too. */
export const sameWhen = (a: When | undefined, b: When | undefined): boolean =>
  a === b ||
  (a !== undefined && b !== undefined && a.unit === b.unit && a.end === b.end && lengthOf(a) === lengthOf(b));

// ---------- For people ----------

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** "7 days", "24 hours", "90 minutes". */
export function lengthText(w: When): string {
  if (w.unit === "day") return count(w.days, "day");
  return w.minutes % 60 ? count(w.minutes, "minute") : count(w.minutes / 60, "hour");
}

/**
 * "2026-12-12", "2026-12-06 to 2026-12-12", "2026-12-12 18:30 UTC" or "24 hours to 2026-12-12 18:30 UTC".
 * `day` writes a date another way.
 */
export function whenText(w: When, day: (d: IsoDate) => string = (d) => d): string {
  if (w.unit === "day") return w.days === 1 ? day(w.end) : `${day(firstDay(w))} to ${day(w.end)}`;
  const end = `${day(dayOf(w.end))} ${timeOf(w.end)} UTC`;
  return isSlot(w) ? end : `${lengthText(w)} to ${end}`;
}
