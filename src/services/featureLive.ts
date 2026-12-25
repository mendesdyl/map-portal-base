// The latest reading for a gauge or station, shown as "Latest: 1,230 ft³/s · Dec 15, 14:30 UTC". A plain
// fetch, so the service must allow browsers to read it. How an answer is read depends on the service: a
// feature registers a reader, and the layer's `popup.live.parser` names it. A failure is said, never dropped.
import { answerOf, failed, type Answer } from "../core/answer";
import { readList } from "./errorReport";
import type { LiveRequest } from "./featurePopup";
import { formatUtc } from "./featurePopup";
import { REQUEST_LIMIT_MS, whyNoAnswer, within } from "./request";

export interface Reading {
  /** Series name when a station reports more than one ("Streamflow"); empty otherwise. */
  label: string;
  value: number;
  units: string;
  /** Observation time, ms since the epoch. */
  time: number;
}

const MS_HOUR = 3_600_000;

/** "ft3/s" → "ft³/s", "m3/s" → "m³/s". */
export function prettyUnits(u: string): string {
  return u.replace(/([a-z])3(?=\/|$)/g, "$1³").replace(/([a-z])2(?=\/|$)/g, "$1²");
}

/**
 * Turns a service's answer into readings: none when it says there are none. Throws when it says that something
 * went wrong, or makes no sense. Pure.
 */
export type LiveReader = (json: unknown, request: LiveRequest) => Reading[];

/** "Latest: 1,230 ft³/s · Dec 15, 14:30 UTC" (a series name goes after "Latest" when there are several). */
export function readingText(r: Reading, withLabel: boolean): string {
  const v = r.value.toLocaleString("en-US", { maximumFractionDigits: 2 });
  const label = withLabel && r.label ? ` ${r.label.toLowerCase()}` : "";
  return `Latest${label}: ${v}${r.units ? ` ${r.units}` : ""} · ${formatUtc(r.time, { year: false })}`;
}

/** The lines to show: one for each reading newer than `maxAgeHours`. */
export function liveLines(readings: Reading[], req: LiveRequest, now: number): string[] {
  const fresh = readings.filter((r) => now - r.time <= req.maxAgeHours * MS_HOUR);
  return fresh.map((r) => readingText(r, fresh.length > 1));
}

/** Fetches and formats the reading. `none` is no recent reading; a failure says why. */
export async function fetchLive(
  read: LiveReader | undefined,
  req: LiveRequest,
  signal: AbortSignal,
  now: number = Date.now(),
  limitMs = REQUEST_LIMIT_MS,
): Promise<Answer<string>> {
  if (!read) return failed(`this portal has no reader called "${req.parser}"`);
  try {
    const json = await within(limitMs, signal, async (s): Promise<unknown> => {
      const res = await fetch(req.url, { signal: s });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    });
    const readable = (r: unknown) => {
      const { value, time } = Object(r) as Partial<Reading>;
      return Number.isFinite(value) && Number.isFinite(time) ? (r as Reading) : null;
    };
    return answerOf(liveLines(readList(read(json, req), readable, "readings"), req, now));
  } catch (e) {
    return failed(whyNoAnswer(e));
  }
}
