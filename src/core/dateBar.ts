// What the date bar shows and does, without the DOM: its From control and pill, how far a step goes, which
// lengths it offers and where the end of the window settles.
import {
  dayWindow,
  endDay,
  firstDay,
  lengthText,
  MAX_DAYS,
  MAX_MINUTES,
  MIN_MINUTES,
  minuteWindow,
  momentOf,
  moveEnd,
  resizeWindow,
  sameWhen,
  shiftWindow,
} from "../time/window";
import { dayOf, instantAt, latestDate, timeOf, toInstant } from "./dates";
import { limitFor, nearestAvailable, stepAvailable } from "./slots";
import {
  DAY,
  finestStep,
  isSubDaily,
  slotLayers,
  slotsOfDay,
  snapInstant,
  snapToStep,
  stepWhen,
  subDailyLayers,
  windowAt,
  windowRanges,
} from "./steps";
import type { AppState, Config, IsoDate, IsoTime, When } from "./types";

// ---------- The From control: the first day of a window of days ----------

export const isRange = (w: When): boolean => w.unit === "day" && w.days > 1;

/** The From control starts open only when the link has a range, and nothing else on the bar shows its length. */
export const initialFromOpen = (w: When, hasLengths: boolean): boolean => isRange(w) && !hasLengths;

/** Accessible name and tooltip of the calendar button that shows / hides the From control. */
export function fromToggleLabel(open: boolean, w: When): string {
  if (open) return "Hide From date";
  return isRange(w) ? `Show From date (${firstDay(w)})` : "Show From date";
}

/** True when the From control is hidden but a range is still in effect (the button shows a dot). */
export const fromHiddenWithValue = (open: boolean, w: When): boolean => !open && isRange(w);

/** What the From control holds: nothing for a single day. */
export const fromValue = (w: When): IsoDate | "" => (isRange(w) ? firstDay(w) : "");

/**
 * The days from `day` to the end of the window, at most 31. When that makes no range (no day, or one that is not before
 * the end) only the range goes: `before`, the window that was there before it, comes back with its time of day, on the
 * day that the window ends on now. A window that was no range stays as it is.
 */
export function windowFrom(w: When, day: IsoDate | null, before: When | null, now: Date = new Date()): When {
  const ago = day === null ? 0 : Math.round((Date.parse(endDay(w)) - Date.parse(day)) / 86_400_000);
  if (ago > 0) return resizeWindow(w, "day", ago + 1, now);
  if (!isRange(w)) return w;
  return before ? moveEnd(before, endDay(w), now) : resizeWindow(w, "day", 1, now);
}

// ---------- The length ----------

const DAYS: readonly number[] = [1, 2, 3, 5, 7, 10, 14, 21, MAX_DAYS];
const MINUTES: readonly number[] = [MIN_MINUTES, 30, 60, 180, 360, 720, MAX_MINUTES];

export interface LengthOption {
  /** "7 day" or "1440 minute", see `lengthFrom`. */
  value: string;
  label: string;
}

const optionOf = (w: When): LengthOption => ({
  value: w.unit === "day" ? `${w.days} day` : `${w.minutes} minute`,
  label: lengthText(w),
});
export const lengthValue = (w: When): string => optionOf(w).value;

/**
 * The lengths that a layer on the map can show, shortest first, and the one in use. Nothing when no layer takes a
 * window: then the control is not there.
 */
export function lengthOptions(state: AppState, config: Config): LengthOption[] {
  const ranges = windowRanges(state, config);
  if (!ranges.length) return [];
  const { when } = state;
  const lengths = (unit: When["unit"], usual: readonly number[]) => {
    const taken = ranges.flatMap((r) => r[unit] ?? []);
    const all = usual.filter((n) => taken.some((r) => n >= r.min && n <= r.max));
    for (const r of taken) all.push(r.min, r.max);
    if (when.unit === unit) all.push(when.unit === "day" ? when.days : when.minutes);
    return [...new Set(all)].sort((a, b) => a - b);
  };
  const { end } = when;
  return [
    ...lengths("minute", MINUTES).map((n) => optionOf(minuteWindow(instantAt(dayOf(end), "12:00"), n))),
    ...lengths("day", DAYS).map((n) => optionOf(dayWindow(dayOf(end), n))),
  ];
}

/** The window with the length of an option. Its end stays. */
export function lengthFrom(w: When, value: string, now: Date = new Date()): When {
  const [n, unit] = value.split(" ");
  return resizeWindow(w, unit === "day" ? "day" : "minute", Number(n), now);
}

// ---------- Hours and minutes ----------

/** The times that have a file on a day, on the shown grid; null when nobody knows. */
export type SlotsOn = (day: IsoDate) => readonly IsoTime[] | null;

/** Hours and minutes show for a layer with slots, and for a window that is counted in minutes. */
export const showsTime = (state: AppState, config: Config): boolean =>
  slotLayers(state, config).length > 0 ||
  (state.when.unit === "minute" && subDailyLayers(state, config).length > 0);

/** The time of day the hour and minute controls stand at. */
export function shownTime(state: AppState, config: Config): IsoTime {
  const at = timeOf(momentOf(state.when));
  return slotLayers(state, config).length ? snapToStep(at, finestStep(state, config)) : at;
}

/**
 * The window one step back or on. Slots go to the previous or next one that has a file, whole days go by days.
 * Null when there is nothing that way.
 */
export function neighbour(
  state: AppState,
  config: Config,
  dir: 1 | -1,
  slotsOn: SlotsOn,
  now: Date = new Date(),
): When | null {
  const { when } = state;
  const step = finestStep(state, config);
  const slots = slotLayers(state, config).length > 0;
  let next: When | null;
  if (slots && !isRange(when)) {
    const at = stepAvailable(snapInstant(momentOf(when), step), dir, slotsOn, slotsOfDay(step), now);
    next = at === null ? null : windowAt(state, config, at, now);
  } else if (when.unit === "minute" && isSubDaily(step)) next = shiftWindow(when, dir * step.minutes, now);
  else next = stepWhen(when, isSubDaily(step) ? DAY : step, dir, now);
  return next && sameWhen(next, when) ? null : next;
}

/** The window with another time of day, chosen by hand: on a slot, where slots count. */
export function atTime(state: AppState, config: Config, time: IsoTime, now: Date = new Date()): When {
  const at = instantAt(endDay(state.when), time);
  const latest = toInstant(now);
  const capped = at < latest ? at : latest;
  const slots = slotLayers(state, config).length > 0;
  return windowAt(state, config, slots ? snapInstant(capped, finestStep(state, config)) : capped, now);
}

/**
 * The window that the layers on the map can show. With none that uses hours and minutes it is the day at the end
 * (so no stale time stays in the link). With one that shows slots, an end that has no file moves to the nearest
 * slot of the day that has one, the same or an earlier one first; a day without any keeps its time, so that the
 * layer can say that there is no data. Whole days, and minutes that no slot has to match, stay as they are.
 */
export function settled(state: AppState, config: Config, slotsOn: SlotsOn, now: Date = new Date()): When {
  const { when } = state;
  if (!subDailyLayers(state, config).length)
    return when.unit === "minute" ? dayWindow(earlier(endDay(when), latestDate(now))) : when;
  if (!slotLayers(state, config).length || isRange(when)) return when;
  const day = endDay(when);
  const time = timeOf(momentOf(when));
  const slot = nearestAvailable(slotsOn(day), shownTime(state, config), limitFor(day, now));
  return slot && slot !== time ? windowAt(state, config, instantAt(day, slot), now) : when;
}
const earlier = (a: string, b: string) => (a < b ? a : b);

// ---------- The pill ----------

/** Text of the collapsed pill: the day, plus the UTC time when it shows hours, and the length of a longer window. */
export function pillText(w: When, withTime: boolean): string {
  const time = withTime && w.unit === "minute" ? ` ${timeOf(w.end)}` : "";
  const end = `${endDay(w)}${time}`;
  const single = w.unit === "day" ? w.days === 1 : w.minutes === MIN_MINUTES;
  return single ? end : `${lengthText(w)} to ${end}`;
}

/** Accessible name of the pill (starts with its visible text). */
export function pillLabel(text: string, withTime: boolean): string {
  return `${text}${withTime ? " UTC" : ""}, show date bar`;
}

export const COLLAPSED_KEY = "mp.datebar.collapsed";

/** What the preference needs of a browser's storage. */
interface Store {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** Read the remembered collapsed preference; storage errors (private mode) mean "not collapsed". */
export function readCollapsed(store: Store | null): boolean {
  try {
    return store?.getItem(COLLAPSED_KEY) === "1";
  } catch {
    return false;
  }
}

export function writeCollapsed(store: Store | null, collapsed: boolean): void {
  try {
    if (collapsed) store?.setItem(COLLAPSED_KEY, "1");
    else store?.removeItem(COLLAPSED_KEY);
  } catch {
    /* preference only; ignore */
  }
}

/**
 * Is the bar shown as its pill? The saved preference wins; otherwise a short viewport (at or below
 * `compact`, see app.json ui.dateBar.collapseBelowHeight) collapses it, unless the user opened it
 * for this visit (`peek`). `reveal` (a layer with hours and minutes was just added) opens it whatever
 * the rest says, until the user retracts it again. The preference itself is never changed by the
 * automatic rules.
 */
export function isCollapsed(pref: boolean, compact: boolean, peek: boolean, reveal = false): boolean {
  return !reveal && (pref || (compact && !peek));
}

/**
 * Did a layer with hours and minutes just arrive? True when `next` holds an instance uid that `prev`
 * did not. `prev` null is the first look (page load): never a reveal, so a link keeps the saved choice.
 */
export function gainedSubDaily(prev: readonly string[] | null, next: readonly string[]): boolean {
  if (prev === null) return false;
  const had = new Set(prev);
  return next.some((uid) => !had.has(uid));
}

/** CSS media query that matches while the viewport is shorter than `px` (null when the rule is off). */
export function compactQuery(px: number): string | null {
  return px > 0 ? `(max-height: ${Math.ceil(px) - 1}px)` : null;
}
