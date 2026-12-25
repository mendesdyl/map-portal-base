import { describe, expect, it } from "vitest";
import { millis, parts } from "./calendar";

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
  it("gives ArcGIS epoch milliseconds in UTC", () => {
    expect(millis("2026-12-10")).toBe(Date.UTC(2026, 11, 10));
    expect(millis("2026-12-10", 18)).toBe(Date.UTC(2026, 11, 10, 18));
  });
});
