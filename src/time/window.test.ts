import * as fc from "fast-check";
import { afterEach, describe, expect, it } from "vitest";
import { dayOf, isIsoDate, isIsoInstant, latestDate, toInstant } from "../core/dates";
import type { When } from "../core/types";
import { days, nows, windows } from "./fixtures/windows";
import {
  clampWindow,
  daysOf,
  dayWindow,
  endDay,
  endTime,
  FIRST_DAY,
  firstDay,
  hasDay,
  hasInstant,
  isSlot,
  lengthText,
  minuteWindow,
  moveEnd,
  resizeWindow,
  sameWhen,
  shiftWindow,
  startOf,
  toDayWindow,
  toMinuteWindow,
  whenText,
} from "./window";

const NOW = new Date("2026-12-14T18:37:45Z");

/** Everything the type promises. */
function expectInRange(w: When): void {
  if (w.unit === "day") {
    expect(isIsoDate(w.end), w.end).toBe(true);
    expect(Number.isInteger(w.days) && w.days >= 1 && w.days <= 31, `${w.days} days`).toBe(true);
  } else {
    expect(isIsoInstant(w.end), w.end).toBe(true);
    expect(Number.isInteger(w.minutes) && w.minutes >= 10 && w.minutes <= 1440, `${w.minutes} min`).toBe(
      true,
    );
  }
  expect(startOf(w) >= `${FIRST_DAY}T00:00Z`, `starts ${startOf(w)}`).toBe(true);
}
function expectNotLater(w: When, now: Date): void {
  if (w.unit === "day") expect(w.end <= latestDate(now), `${w.end} at ${now.toISOString()}`).toBe(true);
  else expect(w.end <= toInstant(now), `${w.end} at ${now.toISOString()}`).toBe(true);
}

describe("making a window", () => {
  it("cuts a length that is out of range", () => {
    expect(dayWindow("2026-12-12", 0)).toEqual({ unit: "day", end: "2026-12-12", days: 1 });
    expect(dayWindow("2026-12-12", 99)).toEqual({ unit: "day", end: "2026-12-12", days: 31 });
    expect(dayWindow("2026-12-12", 2.9)).toEqual({ unit: "day", end: "2026-12-12", days: 2 });
    expect(minuteWindow("2026-12-12T18:30Z", 1)).toMatchObject({ minutes: 10 });
    expect(minuteWindow("2026-12-12T18:30Z", 5000)).toMatchObject({ minutes: 1440 });
    expect(minuteWindow("2026-12-12T18:30Z", NaN)).toMatchObject({ minutes: 10 });
    expect(dayWindow("2026-12-12", Infinity)).toMatchObject({ days: 31 });
  });

  it("never starts before the first day", () => {
    expect(dayWindow("0001-01-01", 5)).toEqual({ unit: "day", end: "1000-01-05", days: 5 });
    expect(minuteWindow("1000-01-01T00:00Z", 60)).toEqual({
      unit: "minute",
      end: "1000-01-01T01:00Z",
      minutes: 60,
    });
  });
});

describe("no window in the future", () => {
  it("ends today, or this minute", () => {
    expect(clampWindow(dayWindow("2027-03-01", 7), NOW)).toEqual(dayWindow("2026-12-14", 7));
    expect(clampWindow(minuteWindow("2026-12-14T18:38Z", 60), NOW)).toEqual(
      minuteWindow("2026-12-14T18:37Z", 60),
    );
  });
  it("gives the window itself when nothing is wrong with it", () => {
    const w = dayWindow("2026-12-14", 7);
    expect(clampWindow(w, NOW)).toBe(w);
  });
});

describe("changing a window", () => {
  it("shifts by its own unit, over leap days, month and year ends and midnight", () => {
    expect(shiftWindow(dayWindow("2024-02-28", 3), 1, NOW)).toEqual(dayWindow("2024-02-29", 3));
    expect(shiftWindow(dayWindow("2025-02-28"), 1, NOW)).toEqual(dayWindow("2025-03-01"));
    expect(shiftWindow(dayWindow("2026-01-01", 7), -1, NOW)).toEqual(dayWindow("2025-12-31", 7));
    expect(shiftWindow(minuteWindow("2025-12-31T23:50Z", 60), 10, NOW)).toEqual(
      minuteWindow("2026-01-01T00:00Z", 60),
    );
  });
  it("stops at now, and at the first day, however far it should go", () => {
    expect(shiftWindow(dayWindow("2026-12-12", 7), 1e15, NOW)).toEqual(dayWindow("2026-12-14", 7));
    expect(shiftWindow(dayWindow("2026-12-12", 7), -1e15, NOW)).toEqual(dayWindow("1000-01-07", 7));
    expect(shiftWindow(minuteWindow("2026-12-12T00:00Z"), Infinity, NOW)).toEqual(
      minuteWindow("2026-12-14T18:37Z"),
    );
    expect(shiftWindow(dayWindow("2026-12-12", 7), NaN, NOW)).toEqual(dayWindow("2026-12-12", 7));
  });
  it("moves its end to a day or a moment, and keeps unit and length", () => {
    const night = minuteWindow("2026-12-12T18:30Z", 360);
    expect(moveEnd(night, "2026-12-10", NOW)).toEqual(minuteWindow("2026-12-10T18:30Z", 360));
    expect(moveEnd(night, "2026-12-10T06:00Z", NOW)).toEqual(minuteWindow("2026-12-10T06:00Z", 360));
    // Later today than it is now.
    expect(moveEnd(minuteWindow("2026-12-12T23:50Z", 360), "2026-12-14", NOW)).toEqual(
      minuteWindow("2026-12-14T18:37Z", 360),
    );
    expect(moveEnd(dayWindow("2026-12-12", 7), "2026-12-10T06:00Z", NOW)).toEqual(dayWindow("2026-12-10", 7));
  });
  it("keeps its end when it gets another length", () => {
    expect(resizeWindow(dayWindow("2026-12-12", 7), "day", 3, NOW)).toEqual(dayWindow("2026-12-12", 3));
    expect(resizeWindow(minuteWindow("2026-12-12T18:30Z"), "minute", 1440, NOW)).toEqual(
      minuteWindow("2026-12-12T18:30Z", 1440),
    );
    expect(resizeWindow(minuteWindow("2026-12-12T18:30Z", 60), "day", 7, NOW)).toEqual(
      dayWindow("2026-12-12", 7),
    );
  });
  it("the last 24 hours are 1440 minutes that end now, not two days", () => {
    expect(resizeWindow(dayWindow("2026-12-14"), "minute", 1440, NOW)).toEqual({
      unit: "minute",
      end: "2026-12-14T18:37Z",
      minutes: 1440,
    });
  });
});

describe("days and minutes", () => {
  it("a window of minutes touches one day or two", () => {
    expect(toDayWindow(minuteWindow("2026-12-12T18:30Z", 60))).toEqual(dayWindow("2026-12-12"));
    expect(toDayWindow(minuteWindow("2026-12-12T18:30Z", 1440))).toEqual(dayWindow("2026-12-12", 2));
    expect(toDayWindow(minuteWindow("2026-01-01T00:30Z", 60))).toEqual(dayWindow("2026-01-01", 2));
    // From 00:00 on, for the moment a window starts from is not in it.
    expect(toDayWindow(minuteWindow("2026-12-12T23:59Z", 1440))).toEqual(dayWindow("2026-12-12"));
    expect(toDayWindow(minuteWindow("2026-12-12T00:59Z", 60))).toEqual(dayWindow("2026-12-12"));
  });
  it("a slot at midnight is of the day that begins", () => {
    expect(toDayWindow(minuteWindow("2026-12-12T00:00Z"))).toEqual(dayWindow("2026-12-12"));
  });
  it("a past day is its 1440 minutes, and the latest day ends now", () => {
    const day = toMinuteWindow(dayWindow("2026-12-12"), NOW);
    expect(day).toEqual(minuteWindow("2026-12-12T23:59Z", 1440));
    expect(hasInstant(day, "2026-12-12T00:00Z") && !hasInstant(day, "2026-12-11T23:59Z")).toBe(true);
    expect(toMinuteWindow(dayWindow("2026-12-14", 7), NOW)).toEqual(minuteWindow("2026-12-14T18:37Z", 1440));
  });

  describe("west of Greenwich", () => {
    const tz = process.env.TZ;
    afterEach(() => {
      process.env.TZ = tz;
    });
    it("the last minutes end now, also when it is tomorrow in UTC", () => {
      process.env.TZ = "America/Los_Angeles";
      const evening = new Date("2026-12-15T01:20:00Z"); // 17:20 on the 14th
      expect(clampWindow(dayWindow("2026-12-15"), evening)).toEqual(dayWindow("2026-12-14"));
      expect(clampWindow(minuteWindow("2026-12-15T01:10Z"), evening)).toEqual(
        minuteWindow("2026-12-15T01:10Z"),
      );
      expect(toMinuteWindow(dayWindow("2026-12-14"), evening)).toEqual(
        minuteWindow("2026-12-15T01:20Z", 1440),
      );
      expect(resizeWindow(minuteWindow("2026-12-15T01:20Z"), "day", 1, evening)).toEqual(
        dayWindow("2026-12-14"),
      );
    });
  });
});

describe("what is in a window", () => {
  it("days, first and last included", () => {
    const w = dayWindow("2024-03-02", 4);
    expect([firstDay(w), endDay(w), endTime(w)]).toEqual(["2024-02-28", "2024-03-02", null]);
    expect(daysOf(w)).toEqual(["2024-02-28", "2024-02-29", "2024-03-01", "2024-03-02"]);
    expect(["2024-02-27", "2024-02-28", "2024-03-02", "2024-03-03"].map((d) => hasDay(w, d))).toEqual([
      false,
      true,
      true,
      false,
    ]);
    expect(hasInstant(w, "2024-02-28T00:00Z") && hasInstant(w, "2024-03-02T23:59Z")).toBe(true);
    expect(hasInstant(w, "2024-03-03T00:00Z")).toBe(false);
  });
  it("minutes, the last included and the start not", () => {
    const w = minuteWindow("2026-01-01T00:30Z", 60);
    expect([startOf(w), endTime(w)]).toEqual(["2025-12-31T23:30Z", "00:30"]);
    expect(daysOf(w)).toEqual(["2025-12-31", "2026-01-01"]);
    expect(
      ["2025-12-31T23:30Z", "2025-12-31T23:31Z", "2026-01-01T00:30Z", "2026-01-01T00:31Z"].map((t) =>
        hasInstant(w, t),
      ),
    ).toEqual([false, true, true, false]);
  });
  it("compares by what is in them", () => {
    expect(sameWhen(dayWindow("2026-12-12"), dayWindow("2026-12-12"))).toBe(true);
    expect(sameWhen(dayWindow("2026-12-12"), dayWindow("2026-12-12", 2))).toBe(false);
    expect(sameWhen(undefined, dayWindow("2026-12-12"))).toBe(false);
    expect(sameWhen(undefined, undefined)).toBe(true);
  });
});

describe("a window in words", () => {
  it("says length and dates", () => {
    expect(
      [
        dayWindow("2026-12-12"),
        dayWindow("2026-12-12", 7),
        minuteWindow("2026-12-12T18:30Z"),
        minuteWindow("2026-12-12T18:30Z", 90),
        minuteWindow("2026-12-12T18:30Z", 1440),
      ].map((w) => [lengthText(w), whenText(w)]),
    ).toEqual([
      ["1 day", "2026-12-12"],
      ["7 days", "2026-12-06 to 2026-12-12"],
      ["10 minutes", "2026-12-12 18:30 UTC"],
      ["90 minutes", "90 minutes to 2026-12-12 18:30 UTC"],
      ["24 hours", "24 hours to 2026-12-12 18:30 UTC"],
    ]);
    expect(whenText(dayWindow("2026-12-12", 2), (d) => d.slice(8))).toBe("11 to 12");
  });
});

describe("for any window", () => {
  const anything = fc.double({ noNaN: false });
  it("what comes out is in range and never in the future", async () => {
    await fc.assert(
      fc.property(windows, nows, anything, days, (w, now, n, day) => {
        for (const out of [
          clampWindow(w, now),
          shiftWindow(w, n, now),
          moveEnd(w, day, now),
          moveEnd(w, `${day}T00:00Z`, now),
          resizeWindow(w, "day", n, now),
          resizeWindow(w, "minute", n, now),
        ]) {
          expectInRange(out);
          expectNotLater(out, now);
        }
      }),
    );
  });
  it("whatever length it is made with is in range", async () => {
    await fc.assert(
      fc.property(days, anything, (day, n) => {
        expectInRange(dayWindow(day, n));
        expectInRange(minuteWindow(`${day}T23:59Z`, n));
      }),
    );
  });
  it("shifting forth and back gives the same window, unless it met now or the first day", async () => {
    await fc.assert(
      fc.property(windows, nows, fc.integer({ min: -50_000, max: 50_000 }), (raw, now, n) => {
        const w = clampWindow(raw, now);
        const there = shiftWindow(w, n, now);
        const clamped =
          there.end === FIRST_DAY || firstDay(there) === FIRST_DAY || endDay(there) >= latestDate(now);
        if (!clamped) expect(shiftWindow(there, -n, now)).toEqual(w);
        expect(lengthText(there)).toBe(lengthText(w));
      }),
    );
  });
  it("another length keeps the end", async () => {
    await fc.assert(
      fc.property(windows, nows, anything, (raw, now, n) => {
        const w = clampWindow(raw, now);
        // Only next to the first day is there no room for the length.
        fc.pre(endDay(w) > "1000-02-01");
        expect(resizeWindow(w, w.unit, n, now).end).toBe(w.end);
        expect(endDay(resizeWindow(w, "day", n, now)) <= endDay(w)).toBe(true);
      }),
    );
  });
  it("as days it leaves out nothing", async () => {
    await fc.assert(
      fc.property(windows, fc.integer({ min: 0, max: 1439 }), (w, back) => {
        fc.pre(w.unit === "minute" && back < w.minutes && !isSlot(w));
        const at = toInstant(new Date(Date.parse(w.end) - back * 60_000));
        expect(hasInstant(w, at)).toBe(true);
        expect(hasDay(toDayWindow(w), dayOf(at))).toBe(true);
        expect(daysOf(w)).toContain(dayOf(at));
      }),
    );
  });
});
