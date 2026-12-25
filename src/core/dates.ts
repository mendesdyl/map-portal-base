// UTC calendar helpers shared by the store, URL codec and date bar. All dates are UTC.
import type { IsoDate, IsoInstant, IsoTime } from "./types";

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const ISO_TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

export function isIsoDate(s: string): s is IsoDate {
  if (!ISO_DATE.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(s);
}

export function isIsoTime(s: string): s is IsoTime {
  return ISO_TIME.test(s);
}

export function isIsoInstant(s: string): s is IsoInstant {
  return s.length === 17 && s[10] === "T" && s[16] === "Z" && isIsoDate(dayOf(s)) && isIsoTime(timeOf(s));
}

export function toIsoDate(d: Date): IsoDate {
  return d.toISOString().slice(0, 10);
}

/** The minute that `d` falls in. */
export function toInstant(d: Date): IsoInstant {
  return `${d.toISOString().slice(0, 16)}Z`;
}

export const instantAt = (day: IsoDate, time: IsoTime): IsoInstant => `${day}T${time}Z`;
/** The day of a moment; a day gives itself. */
export const dayOf = (at: IsoInstant | IsoDate): IsoDate => at.slice(0, 10);
export const timeOf = (at: IsoInstant): IsoTime => at.slice(11, 16);

export function parseIsoDate(s: IsoDate, time: IsoTime | null = null): Date {
  return new Date(`${s}T${time ?? "00:00"}:00Z`);
}

export function addDays(s: IsoDate, n: number): IsoDate {
  const d = parseIsoDate(s);
  d.setUTCDate(d.getUTCDate() + n);
  return toIsoDate(d);
}

export function addMonths(s: IsoDate, n: number): IsoDate {
  const d = parseIsoDate(s);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + n);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return toIsoDate(d);
}

/**
 * "Today" is the UTC calendar date, the same clock `defaultDaysBack`, the URL codec and the time
 * engine use. Every function that needs the current time takes `now` so tests can inject a clock.
 */
export function todayUtc(now: Date = new Date()): IsoDate {
  return toIsoDate(now);
}

/**
 * The latest selectable date: the earlier of today's UTC date and the user's local date. Data dates
 * are UTC, but west of Greenwich the UTC date rolls over before the user's own day does (from 16:00
 * in California), and a date that is tomorrow on the user's clock must not be offered.
 */
export function latestDate(now: Date = new Date()): IsoDate {
  const utc = todayUtc(now);
  const pad = (n: number) => String(n).padStart(2, "0");
  const local = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  return local < utc ? local : utc;
}

/** The current UTC time of day, "HH:mm". */
export function nowTimeUtc(now: Date = new Date()): IsoTime {
  return now.toISOString().slice(11, 16);
}

/** A date no later than `latestDate`. Future dates are not selectable. */
export function clampDate(date: IsoDate, now: Date = new Date()): IsoDate {
  const today = latestDate(now);
  return date > today ? today : date;
}

/**
 * Clamp a date and optional time so the pair is not later than `now`. A future date becomes today;
 * on today a time later than the current UTC time becomes the current time. `null` time stays null.
 */
export function clampDateTime(
  date: IsoDate,
  time: IsoTime | null,
  now: Date = new Date(),
): { date: IsoDate; time: IsoTime | null } {
  const d = clampDate(date, now);
  const nowT = nowTimeUtc(now);
  const t = time !== null && d === todayUtc(now) && time > nowT ? nowT : time;
  return { date: d, time: t };
}

/** "YYYYMMDD" (legacy portal format) → IsoDate, or null when invalid. */
export function fromCompact(s: string): IsoDate | null {
  if (!/^\d{8}$/.test(s)) return null;
  const iso = `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
  return isIsoDate(iso) ? iso : null;
}

/** Shift a date+time by minutes, returning the new pair. */
export function addMinutes(date: IsoDate, time: IsoTime, minutes: number): { date: IsoDate; time: IsoTime } {
  const d = parseIsoDate(date, time);
  d.setUTCMinutes(d.getUTCMinutes() + minutes);
  return { date: toIsoDate(d), time: d.toISOString().slice(11, 16) };
}

/**
 * The rolling day strip: `days` consecutive dates with `selected` in the middle, except that the
 * window never runs past `latest`; near today it ends at `latest` and the selection sits right of
 * centre. `days` should be odd (an even count puts the extra day before the selection).
 */
export function stripWindow(selected: IsoDate, latest: IsoDate, days: number): IsoDate[] {
  const n = Math.max(1, Math.floor(days));
  const after = Math.floor((n - 1) / 2);
  const centredEnd = addDays(selected, after);
  const end = centredEnd < latest ? centredEnd : latest;
  return Array.from({ length: n }, (_, i) => addDays(end, i - n + 1));
}
