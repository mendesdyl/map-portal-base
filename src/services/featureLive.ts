// The latest reading for a gauge or station, shown as "Latest: 1,230 ft³/s · Dec 15, 14:30 UTC".
// Both services read here (USGS Instantaneous Values and CO-OPS) send Access-Control-Allow-Origin: *, so this is a
// plain fetch. Parsers are pure; the UI calls `fetchLive` and silently drops a failed one.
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

/** Readings from a USGS `nwis/iv` JSON answer (the newest value of each series with one). */
interface UsgsSeries {
  variable?: { variableName?: unknown; unit?: { unitCode?: unknown }; noDataValue?: unknown };
  values?: Array<{ value?: Array<{ value?: unknown; dateTime?: unknown }> }>;
}

export function parseUsgsIv(json: unknown): Reading[] {
  const series = (json as { value?: { timeSeries?: unknown } } | null)?.value?.timeSeries;
  if (!Array.isArray(series)) return [];
  const out: Reading[] = [];
  for (const ts of series as UsgsSeries[]) {
    const nodata = Number(ts.variable?.noDataValue);
    const values = ts.values?.[0]?.value ?? [];
    const last = values[values.length - 1];
    const value = Number(last?.value);
    const time = Date.parse(String(last?.dateTime ?? ""));
    if (!last || !Number.isFinite(value) || value === nodata || !Number.isFinite(time)) continue;
    const name = String(ts.variable?.variableName ?? "");
    out.push({
      label: name.split(",")[0]?.trim() ?? "",
      value,
      units: prettyUnits(String(ts.variable?.unit?.unitCode ?? "")),
      time,
    });
  }
  return out;
}

/** The reading from a CO-OPS `datagetter` answer (`date=latest`, GMT). `units` comes from config. */
export function parseCoopsLatest(json: unknown, units: string): Reading[] {
  const d = (json as { data?: Array<{ t?: unknown; v?: unknown }> } | null)?.data;
  const last = Array.isArray(d) ? d[d.length - 1] : undefined;
  const value = Number(last?.v);
  const time = Date.parse(`${String(last?.t ?? "").replace(" ", "T")}Z`);
  if (!last || String(last.v ?? "").trim() === "" || !Number.isFinite(value) || !Number.isFinite(time))
    return [];
  return [{ label: "", value, units, time }];
}

export const LIVE_PARSERS: Record<LiveRequest["parser"], (json: unknown, req: LiveRequest) => Reading[]> = {
  "usgs-iv": (json) => parseUsgsIv(json),
  "coops-latest": (json, req) => parseCoopsLatest(json, req.units),
};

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
  req: LiveRequest,
  signal: AbortSignal,
  now: number = Date.now(),
): Promise<string[] | null> {
  try {
    const res = await fetch(req.url, { signal });
    if (!res.ok) return null;
    const readings = LIVE_PARSERS[req.parser](await res.json(), req);
    return liveLines(readings, req, now);
  } catch {
    return null;
  }
}
