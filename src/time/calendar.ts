// UTC calendar arithmetic shared by the URL templates. Pure.
import type { IsoDate, IsoTime } from "../core/types";

export interface CalendarParts {
  YYYY: string;
  MM: string;
  DD: string;
  /** Day of year, 3 digits. */
  JJJ: string;
  doy: number;
  hh: string;
  mm: string;
  year: number;
  month: number; // 1-12
  day: number;
}

const pad = (n: number, w: number) => String(n).padStart(w, "0");

function dayOfYear(y: number, m: number, d: number): number {
  return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(y, 0, 1)) / 86_400_000) + 1;
}

export function parts(date: IsoDate, time: IsoTime | null = null): CalendarParts {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const [hh = "00", mi = "00"] = (time ?? "00:00").split(":");
  const doy = dayOfYear(y, m, d);
  return {
    YYYY: String(y),
    MM: pad(m, 2),
    DD: pad(d, 2),
    JJJ: pad(doy, 3),
    doy,
    hh,
    mm: mi,
    year: y,
    month: m,
    day: d,
  };
}

/** Epoch milliseconds at 00:00 UTC (or the given hour), as ArcGIS `time=` expects. */
export function millis(date: IsoDate, hour = 0): number {
  const p = parts(date);
  return Date.UTC(p.year, p.month - 1, p.day, hour);
}
