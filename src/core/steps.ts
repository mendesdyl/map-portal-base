// Native time steps (ISO-8601 durations like "P1D", "P1M", "PT10M") and stepping a date by one.
import { MAX_MINUTES, MIN_MINUTES, minuteWindow, momentOf, moveEnd, sameWhen } from "../time/window";
import { addDays, addMinutes, addMonths, dayOf, instantAt, timeOf, toInstant } from "./dates";
import type {
  AppState,
  Config,
  IsoDate,
  IsoInstant,
  IsoTime,
  LayerInstance,
  LayerSource,
  LengthRange,
  TimeTemplate,
  When,
} from "./types";

export interface Step {
  months: number;
  days: number;
  minutes: number;
}

const DURATION = /^P(?:(\d+)Y)?(?:(\d+)M)?(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?)?$/;

export function parseStep(s: string): Step | null {
  const m = DURATION.exec(s);
  if (!m || s === "P" || s.endsWith("T")) return null;
  const n = (i: number) => Number(m[i] ?? 0);
  const step = { months: n(1) * 12 + n(2), days: n(3) * 7 + n(4), minutes: n(5) * 60 + n(6) };
  return step.months || step.days || step.minutes ? step : null;
}

/** Approximate length in minutes, only for comparing steps. */
export function stepMinutes(s: Step): number {
  return s.months * 30 * 1440 + s.days * 1440 + s.minutes;
}

export const DAY: Readonly<Step> = { months: 0, days: 1, minutes: 0 };

export function isSubDaily(s: Step): boolean {
  return s.months === 0 && s.days === 0 && s.minutes > 0;
}

/** The time template of a source, when it has one. */
export const timeTemplate = (source: LayerSource | undefined): TimeTemplate | undefined =>
  source && "time" in source ? source.time : undefined;

/** A layer that follows the portal's window, and how it uses time. */
export interface FollowingLayer {
  inst: LayerInstance;
  step: Step;
  lagMinutes: number;
  /** The windows it takes. A layer without shows the one day or slot at the end. */
  window?: TimeTemplate["window"];
}

function following(state: AppState, config: Config): FollowingLayer[] {
  return state.layers.flatMap((inst) => {
    const time = inst.when ? undefined : timeTemplate(config.layers.get(inst.id)?.source);
    const step = time && parseStep(time.step);
    if (!time || !step) return [];
    const { lagMinutes = 0, window } = time;
    return [{ inst, step, lagMinutes, ...(window ? { window } : {}) }];
  });
}

/** Active layers that follow the portal's window and can use hours and minutes. */
export function subDailyLayers(state: AppState, config: Config): FollowingLayer[] {
  return following(state, config).filter((l) => isSubDaily(l.step) && (!l.window || l.window.minute));
}

/** Those of them that show one slot, so the end of the window must be a slot that exists. */
export const slotLayers = (state: AppState, config: Config): FollowingLayer[] =>
  subDailyLayers(state, config).filter((l) => !l.window);

/** The windows that the active layers take: they decide which lengths the date bar offers. */
export const windowRanges = (
  state: AppState,
  config: Config,
): { day?: LengthRange; minute?: LengthRange }[] =>
  following(state, config).flatMap((l) => (l.window ? [l.window] : []));

/** Finest native step among layers that follow the portal's window; one day when none declare one. */
export function finestStep(state: AppState, config: Config): Step {
  const steps = following(state, config).map((l) => l.step);
  return steps.reduce<Step | null>((a, b) => (a && stepMinutes(a) <= stepMinutes(b) ? a : b), null) ?? DAY;
}

/** Round a time of day down to the step's slot grid (PT10M: 12:07 → 12:00; PT1H: 12:40 → 12:00). */
export function snapToStep(time: IsoTime, step: Step): IsoTime {
  if (!isSubDaily(step)) return time;
  const [h = 0, m = 0] = time.split(":").map(Number);
  const total = Math.floor((h * 60 + m) / step.minutes) * step.minutes;
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

/** Every slot of a day for a sub-daily step, "00:00" first. Empty for daily and coarser steps. */
export function slotsOfDay(step: Step): IsoTime[] {
  if (!isSubDaily(step) || step.minutes > 1440) return [];
  const out: IsoTime[] = [];
  for (let t = 0; t < 1440; t += step.minutes) {
    out.push(`${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`);
  }
  return out;
}

export const snapInstant = (at: IsoInstant, step: Step): IsoInstant =>
  instantAt(dayOf(at), snapToStep(timeOf(at), step));

/** The newest slot at `at` or before it, and not later than `now`. */
export const slotAt = (at: IsoInstant, step: Step, now: Date = new Date()): IsoInstant => {
  const latest = toInstant(now);
  return snapInstant(at < latest ? at : latest, step);
};

/**
 * The newest slot that should exist: `now` minus the product's publication lag, snapped down to the
 * step. This is the fallback when no snapshot says better.
 */
export const latestSlot = (step: Step, lagMinutes: number, now: Date = new Date()): IsoInstant =>
  slotAt(addMinutes(toInstant(now), -lagMinutes), step, now);

/**
 * The portal's window with its end on a day or at a moment. For a moment a window of days becomes one of minutes: a
 * single slot, or as long as a day where a layer takes a window of minutes, so that it does not lose what it shows.
 */
export function windowAt(
  state: AppState,
  config: Config,
  at: IsoDate | IsoInstant,
  now: Date = new Date(),
): When {
  if (state.when.unit === "minute" || at === dayOf(at)) return moveEnd(state.when, at, now);
  const ranges = windowRanges(state, config).flatMap((w) => (w.minute ? [w.minute] : []));
  const longest = Math.max(MIN_MINUTES, ...ranges.map((r) => r.max));
  return moveEnd(minuteWindow(at, Math.min(MAX_MINUTES, longest)), at, now);
}

/**
 * Moves the end of a window by dir × step; its length stays. Never later than `now`. An end that is off the slot
 * grid (set by a URL or a coarser layer) is snapped first, so stepping always lands on a slot. A day gets its hours
 * and minutes from a step that has them.
 */
export function stepWhen(when: When, step: Step, dir: 1 | -1, now: Date = new Date()): When {
  if (isSubDaily(step)) {
    const at = slotAt(addMinutes(snapInstant(momentOf(when), step), dir * step.minutes), step, now);
    return when.unit === "minute" ? moveEnd(when, at, now) : minuteWindow(at);
  }
  let day: IsoDate = dayOf(when.end);
  if (step.months) day = addMonths(day, dir * step.months);
  if (step.days) day = addDays(day, dir * step.days);
  return moveEnd(when, day, now);
}

/**
 * Snap the end of a state's window (from a URL, say) to the slot grid of the finest active layer and clamp it to
 * `now`, so the date bar, the stepper and the requests all agree. Only for layers that show a slot: a window of
 * minutes that nothing else follows may end at any minute.
 */
export function snapStateTime(state: AppState, config: Config, now: Date = new Date()): AppState {
  if (state.when.unit === "day" || !slotLayers(state, config).length) return state;
  const when = moveEnd(state.when, slotAt(state.when.end, finestStep(state, config), now), now);
  return sameWhen(when, state.when) ? state : { ...state, when };
}
