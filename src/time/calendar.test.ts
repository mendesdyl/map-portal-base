import { describe, expect, it } from "vitest";
import { parts, windowMillis } from "./calendar";
import { dayWindow, minuteWindow } from "./window";

describe("calendar helpers", () => {
  it("splits a date, with its day of the year", () => {
    const doy = (d: string) => parts(d).doy;
    expect(["2026-01-01", "2024-02-29", "2024-12-31", "2026-12-10"].map(doy)).toEqual([1, 60, 366, 344]);
    expect(parts("2026-03-05", "18:30")).toMatchObject({
      YYYY: "2026",
      MM: "03",
      DD: "05",
      JJJ: "064",
      hh: "18",
      mm: "30",
    });
  });
  it("gives the first and last millisecond of a window in UTC", () => {
    expect(windowMillis(dayWindow("2027-01-01", 2))).toEqual([
      Date.UTC(2026, 11, 31),
      Date.UTC(2027, 0, 1, 23, 59, 59, 999),
    ]);
    expect(windowMillis(minuteWindow("2026-12-10T18:00Z", 1440))).toEqual([
      Date.UTC(2026, 11, 9, 18),
      Date.UTC(2026, 11, 10, 18),
    ]);
  });
});
