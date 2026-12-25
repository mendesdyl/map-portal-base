// Native time steps (ISO-8601 durations like "P1D", "P1M", "PT10M") and stepping a date by one.
import { addDays, addMinutes, addMonths, clampDateTime, nowTimeUtc, todayUtc } from "./dates";
import type { AppState, Config, IsoDate, IsoTime, LayerInstance } from "./types";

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

/** The time template of a layer's source, when it has one. */
function timeOf(config: Config, id: string) {
  const src = config.layers.get(id)?.source;
  return src && "time" in src ? src.time : undefined;
}

/** Active layers that follow the app date and are sub-daily (these drive the time controls). */
export function subDailyLayers(
  state: AppState,
  config: Config,
): { inst: LayerInstance; step: Step; lagMinutes: number }[] {
  const out: { inst: LayerInstance; step: Step; lagMinutes: number }[] = [];
  for (const inst of state.layers) {
    if (inst.date) continue;
    const t = timeOf(config, inst.id);
    const step = t ? parseStep(t.step) : null;
    if (t && step && isSubDaily(step)) out.push({ inst, step, lagMinutes: t.lagMinutes ?? 0 });
  }
  return out;
}

/** Finest native step among layers that follow the app date; one day when none declare one. */
export function finestStep(state: AppState, config: Config): Step {
  let best: Step | null = null;
  for (const inst of state.layers) {
    if (inst.date) continue;
    const t = timeOf(config, inst.id);
    const s = t ? parseStep(t.step) : null;
    if (s && (!best || stepMinutes(s) < stepMinutes(best))) best = s;
  }
  return best ?? DAY;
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

/**
 * Clamp a date and time to `now` (UTC), then snap the time down to the slot grid. A snapped time is
 * never later than the clamped one, so it is never in the future either.
 */
export function snapDateTime(
  date: IsoDate,
  time: IsoTime | null,
  step: Step,
  now: Date = new Date(),
): { date: IsoDate; time: IsoTime | null } {
  const c = clampDateTime(date, time, now);
  if (!isSubDaily(step)) return c;
  return { date: c.date, time: snapToStep(c.time ?? "00:00", step) };
}

/**
 * The newest slot that should exist: `now` minus the product's publication lag, snapped down to the
 * step. This is the fallback when no snapshot says better.
 */
export function latestSlot(
  step: Step,
  lagMinutes: number,
  now: Date = new Date(),
): { date: IsoDate; time: IsoTime } {
  const t = new Date(now.getTime() - lagMinutes * 60_000);
  return { date: todayUtc(t), time: snapToStep(nowTimeUtc(t), step) };
}

/**
 * Move date (and time, for sub-daily steps) by dir × step. Never goes later than `now`. A time
 * that is off the slot grid (set by a URL or a coarser layer) is snapped first, so stepping always
 * lands on a slot.
 */
export function stepDate(
  date: IsoDate,
  time: IsoTime | null,
  step: Step,
  dir: 1 | -1,
  now: Date = new Date(),
): { date: IsoDate; time: IsoTime | null } {
  let d = date;
  let t = time;
  if (isSubDaily(step)) {
    const r = addMinutes(d, snapToStep(t ?? "00:00", step), dir * step.minutes);
    d = r.date;
    t = r.time;
    return snapDateTime(d, t, step, now);
  }
  if (step.months) d = addMonths(d, dir * step.months);
  if (step.days) d = addDays(d, dir * step.days);
  return clampDateTime(d, t, now);
}

/** True when stepping forward from this date/time cannot move (already at today / now). */
export function atLatest(date: IsoDate, time: IsoTime | null, step: Step, now: Date = new Date()): boolean {
  const n = stepDate(date, time, step, 1, now);
  return n.date === date && (isSubDaily(step) ? n.time === snapToStep(time ?? "00:00", step) : true);
}

/**
 * Snap a state's time (from a URL, say) to the slot grid of the finest active layer and clamp it to
 * `now`, so the date bar, the stepper and the requests all agree. No-op without a time or a sub-daily layer.
 */
export function snapStateTime(state: AppState, config: Config, now: Date = new Date()): AppState {
  if (state.time === null) return state;
  const step = finestStep(state, config);
  if (!isSubDaily(step)) return state;
  const r = snapDateTime(state.date, state.time, step, now);
  return r.date === state.date && r.time === state.time ? state : { ...state, date: r.date, time: r.time };
}
