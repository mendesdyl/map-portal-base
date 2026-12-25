import { describe, expect, it } from "vitest";
import {
  latestDate,
  addDays,
  addMinutes,
  addMonths,
  fromCompact,
  isIsoDate,
  isIsoTime,
  todayUtc,
  clampDate,
  clampDateTime,
  nowTimeUtc,
  stripWindow,
} from "./dates";

describe("dates", () => {
  it("validates ISO dates, including impossible days", () => {
    expect(isIsoDate("2026-12-14")).toBe(true);
    expect(isIsoDate("2026-02-30")).toBe(false);
    expect(isIsoDate("20261214")).toBe(false);
  });
  it("validates times", () => {
    expect(isIsoTime("18:30")).toBe(true);
    expect(isIsoTime("24:00")).toBe(false);
  });
  it("adds days across month and year ends", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2024-03-01", -1)).toBe("2024-02-29");
  });
  it("adds months, clamping the day", () => {
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonths("2026-12-15", 1)).toBe("2027-01-15");
  });
  it("adds minutes across midnight", () => {
    expect(addMinutes("2026-12-14", "23:50", 10)).toEqual({ date: "2026-12-15", time: "00:00" });
  });
  it("parses compact legacy dates", () => {
    expect(fromCompact("20261212")).toBe("2026-12-12");
    expect(fromCompact("20261332")).toBeNull();
  });
  it("gives today in UTC", () => {
    expect(todayUtc(new Date("2026-12-14T23:59:00-05:00"))).toBe("2026-12-15");
  });
});

describe("clamping to today (UTC)", () => {
  const now = new Date("2026-12-14T09:30:00Z");
  it("uses the UTC calendar date even when local time differs", () => {
    expect(todayUtc(new Date("2026-12-14T23:59:00Z"))).toBe("2026-12-14");
    expect(todayUtc(new Date("2026-12-15T00:01:00Z"))).toBe("2026-12-15");
    expect(nowTimeUtc(now)).toBe("09:30");
  });
  it("clamps dates later than today and keeps the rest", () => {
    expect(clampDate("2026-12-15", now)).toBe("2026-12-14");
    expect(clampDate("2026-12-14", now)).toBe("2026-12-14");
    expect(clampDate("2026-01-01", now)).toBe("2026-01-01");
  });
  it("clamps a time later than now on today only", () => {
    expect(clampDateTime("2026-12-14", "09:40", now)).toEqual({ date: "2026-12-14", time: "09:30" });
    expect(clampDateTime("2026-12-14", "09:20", now)).toEqual({ date: "2026-12-14", time: "09:20" });
    expect(clampDateTime("2026-12-13", "23:50", now)).toEqual({ date: "2026-12-13", time: "23:50" });
    expect(clampDateTime("2027-01-01", "23:50", now)).toEqual({ date: "2026-12-14", time: "09:30" });
    expect(clampDateTime("2027-01-01", null, now)).toEqual({ date: "2026-12-14", time: null });
  });
});

describe("latestDate", () => {
  it("is the earlier of the UTC date and the local date", () => {
    const tz = process.env.TZ;
    try {
      process.env.TZ = "America/Los_Angeles";
      // 17:00 PST on 14 Dec is 01:00 UTC on 15 Dec: the 15th is still the future for this user.
      expect(latestDate(new Date("2026-12-15T01:00:00Z"))).toBe("2026-12-14");
      expect(latestDate(new Date("2026-12-14T12:00:00Z"))).toBe("2026-12-14");
      process.env.TZ = "Asia/Tokyo";
      // 08:00 JST on 15 Dec is 23:00 UTC on 14 Dec: data for the 15th does not exist yet.
      expect(latestDate(new Date("2026-12-14T23:00:00Z"))).toBe("2026-12-14");
    } finally {
      process.env.TZ = tz;
    }
  });
});

describe("stripWindow", () => {
  const T = "2026-12-14";
  it("centres the selection", () => {
    expect(stripWindow("2026-12-10", T, 5)).toEqual([
      "2026-12-08",
      "2026-12-09",
      "2026-12-10",
      "2026-12-11",
      "2026-12-12",
    ]);
  });
  it("ends at the latest date near today", () => {
    const w = (d: string) => stripWindow(d, T, 5);
    expect(w("2026-12-14")[0]).toBe("2026-12-10");
    expect(w("2026-12-14")[4]).toBe(T);
    expect(w("2026-12-13")).toEqual(w("2026-12-14"));
    expect(w("2026-12-12")[4]).toBe(T); // exactly centred, ends today
    expect(w("2026-12-11")[4]).toBe("2026-12-13");
  });
  it("never shows a day after latest, even for a future selection", () => {
    expect(stripWindow("2027-01-01", T, 5).at(-1)).toBe(T);
  });
  it("crosses month and year boundaries and leap days", () => {
    expect(stripWindow("2026-01-01", T, 5)).toEqual([
      "2025-12-30",
      "2025-12-31",
      "2026-01-01",
      "2026-01-02",
      "2026-01-03",
    ]);
    expect(stripWindow("2024-03-01", "2026-12-14", 5)).toEqual([
      "2024-02-28",
      "2024-02-29",
      "2024-03-01",
      "2024-03-02",
      "2024-03-03",
    ]);
    expect(stripWindow("2026-12-31", "2027-01-02", 5).at(-1)).toBe("2027-01-02");
  });
  it("supports other odd sizes", () => {
    expect(stripWindow("2026-12-10", T, 3)).toEqual(["2026-12-09", "2026-12-10", "2026-12-11"]);
    expect(stripWindow("2026-12-10", T, 7)).toHaveLength(7);
    expect(stripWindow("2026-12-14", T, 7)[0]).toBe("2026-12-08");
  });
});
