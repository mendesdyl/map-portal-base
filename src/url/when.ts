// A window of time as text, for `d=` of the portal and of a pinned layer. Pure.
//
//   2026-12-12                 one day
//   2026-12-12,7d              7 days, the last one is 12 December
//   2026-12-12T18:30Z          one slot
//   2026-12-12T18:30Z,1440m    1440 minutes up to that moment
import { dayOf, instantAt, isIsoDate, isIsoTime, timeOf } from "../core/dates";
import type { IsoTime, When } from "../core/types";
import { dayWindow, isSlot, minuteWindow } from "../time/window";

/** Inside a layer's fields ":" separates them, so the time goes without: "T1830Z". Reading accepts both. */
export function encodeWhen(w: When, { colon = true } = {}): string {
  if (w.unit === "day") return w.days === 1 ? w.end : `${w.end},${w.days}d`;
  const time = colon ? timeOf(w.end) : timeOf(w.end).replace(":", "");
  return `${dayOf(w.end)}T${time}Z${isSlot(w) ? "" : `,${w.minutes}m`}`;
}

/**
 * Null when there is no day in it. Whatever else cannot be read is left out: a time that does not exist gives the day,
 * and a length in the wrong unit the shortest window. A length out of range becomes the nearest one in range.
 */
export function decodeWhen(text: string): When | null {
  const [, day, hh, mm, n, unit] =
    /^(\d{4}-\d{2}-\d{2})(?:T(\d{2}):?(\d{2})Z?)?(?:,(\d+)([dm])|,.*)?$/.exec(text) ?? [];
  if (!day || !isIsoDate(day)) return null;
  const time: IsoTime | null = hh && mm ? `${hh}:${mm}` : null;
  if (time && isIsoTime(time))
    return minuteWindow(instantAt(day, time), unit === "m" ? Number(n) : undefined);
  return dayWindow(day, unit === "d" ? Number(n) : undefined);
}
