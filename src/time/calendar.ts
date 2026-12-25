// UTC calendar arithmetic shared by the URL templates. Pure.
import type { IsoDate, IsoTime, When } from "../core/types";
import { startOf } from "./window";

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

/** The first and last epoch millisecond of a window, for a service that wants both. */
export function windowMillis(w: When): [start: number, end: number] {
  return [Date.parse(startOf(w)), w.unit === "day" ? Date.parse(w.end) + 86_399_999 : Date.parse(w.end)];
}
