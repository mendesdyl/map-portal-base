// The latest reading for a gauge or station, shown as "Latest: 1,230 ft³/s · Dec 15, 14:30 UTC". A plain
// fetch, so the service must allow browsers to read it. How an answer is read depends on the service: a
// feature registers a reader, and the layer's `popup.live.parser` names it. The UI drops a failed reading.
import type { LiveRequest } from "./featurePopup";
import { formatUtc } from "./featurePopup";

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

/** Turns a service's answer into readings: none when it holds nothing usable. Pure. */
export type LiveReader = (json: unknown, request: LiveRequest) => Reading[];

/** "Latest: 1,230 ft³/s · Dec 15, 14:30 UTC" (a series name goes after "Latest" when there are several). */
export function readingText(r: Reading, withLabel: boolean): string {
  const v = r.value.toLocaleString("en-US", { maximumFractionDigits: 2 });
  const label = withLabel && r.label ? ` ${r.label.toLowerCase()}` : "";
  return `Latest${label}: ${v}${r.units ? ` ${r.units}` : ""} · ${formatUtc(r.time, { year: false })}`;
}

/** The lines to show: readings newer than `maxAgeHours`, or ["No recent reading"] when there are none. */
export function liveLines(readings: Reading[], req: LiveRequest, now: number): string[] {
  const fresh = readings.filter((r) => now - r.time <= req.maxAgeHours * MS_HOUR);
  if (fresh.length === 0) return ["No recent reading"];
  return fresh.map((r) => readingText(r, fresh.length > 1));
}

/** Fetches and formats the reading; null on any failure (the popup then omits the line). */
export async function fetchLive(
  read: LiveReader | undefined,
  req: LiveRequest,
  signal: AbortSignal,
  now: number = Date.now(),
): Promise<string[] | null> {
  if (!read) return null;
  try {
    const res = await fetch(req.url, { signal });
    if (!res.ok) return null;
    const readings = read(await res.json(), req);
    return liveLines(readings, req, now);
  } catch {
    return null;
  }
}
