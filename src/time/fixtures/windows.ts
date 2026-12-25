// Windows and moments for the property tests: any there can be, and more often the ones that go wrong.
import * as fc from "fast-check";
import { instantAt, toInstant, toIsoDate } from "../../core/dates";
import type { IsoDate, IsoInstant, When } from "../../core/types";
import { dayWindow, minuteWindow } from "../window";

const between = (from: string, to: string) =>
  fc.integer({ min: Date.parse(from), max: Date.parse(to) }).map((t) => new Date(t));

/** Leap days, the ends of months and years, a century that has no leap day, and the first day there is. */
const EDGES: readonly IsoDate[] = [
  "1000-01-01",
  "1900-02-28",
  "2000-02-29",
  "2023-02-28",
  "2023-03-01",
  "2024-02-28",
  "2024-02-29",
  "2024-03-01",
  "2024-12-31",
  "2025-01-01",
  "2026-04-30",
];

export const days: fc.Arbitrary<IsoDate> = fc.oneof(
  fc.constantFrom(...EDGES),
  between("1000-01-01T00:00Z", "2100-12-31T00:00Z").map(toIsoDate),
);
const times = fc.oneof(
  fc.constantFrom("00:00", "00:01", "00:09", "00:10", "12:00", "23:50", "23:59"),
  between("2026-01-01T00:00Z", "2026-01-01T23:59Z").map((t) => toInstant(t).slice(11, 16)),
);
export const instants: fc.Arbitrary<IsoInstant> = fc
  .tuple(days, times)
  .map(([day, time]) => instantAt(day, time));

/** Moments to call "now", the first second of a day and the last one included. */
export const nows: fc.Arbitrary<Date> = fc.oneof(
  between("1990-01-01T00:00Z", "2100-01-01T00:00Z"),
  fc.constantFrom("2024-02-29T00:00:00Z", "2024-12-31T23:59:59Z", "2026-01-01T00:00:59Z").map((t) => new Date(t)),
);

export const windows: fc.Arbitrary<When> = fc.oneof(
  fc.tuple(days, fc.integer({ min: 1, max: 31 })).map(([end, n]) => dayWindow(end, n)),
  fc
    .tuple(instants, fc.oneof(fc.constantFrom(10, 60, 1440), fc.integer({ min: 10, max: 1440 })))
    .map(([end, n]) => minuteWindow(end, n)),
);
