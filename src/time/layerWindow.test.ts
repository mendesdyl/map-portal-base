import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { latestDate, todayUtc, toInstant } from "../core/dates";
import type { TimeTemplate, When } from "../core/types";
import { nows, windows } from "./fixtures/windows";
import { layerWindow, showsAll } from "./layerWindow";
import { clampWindow, dayWindow, endDay, lengthOf, minuteWindow } from "./window";

const now = new Date("2026-12-14T18:37:00Z");
const fit = (time: TimeTemplate | undefined, when: When) => layerWindow(time, when, now);
const days = (min: number, max: number): TimeTemplate => ({ step: "P1D", window: { day: { min, max } } });
const minutes = (min: number, max: number): TimeTemplate => ({
  step: "PT10M",
  window: { minute: { min, max } },
});
const both: TimeTemplate = {
  step: "PT10M",
  window: { day: { min: 1, max: 10 }, minute: { min: 10, max: 720 } },
};
const week = dayWindow("2026-12-13", 7);
const last24 = minuteWindow("2026-12-14T18:37Z", 1440);

describe("a layer that takes no window", () => {
  it("shows the day at the end, whatever its step", () => {
    for (const time of [undefined, { step: "P1D" }, { step: "P1M" }, { step: "P1Y" }]) {
      expect(fit(time, week)).toEqual(dayWindow("2026-12-13"));
      expect(fit(time, last24)).toEqual(dayWindow("2026-12-14"));
    }
  });
  it("shows the slot at the end when its step is shorter than a day", () => {
    expect(fit({ step: "PT10M" }, last24)).toEqual(minuteWindow("2026-12-14T18:30Z"));
    expect(fit({ step: "PT1H" }, minuteWindow("2026-12-14T18:37Z"))).toEqual(
      minuteWindow("2026-12-14T18:00Z"),
    );
    // Old links of such a layer without a time open on 00:00.
    expect(fit({ step: "PT10M" }, week)).toEqual(minuteWindow("2026-12-13T00:00Z"));
  });
  it("leaves something out when its one picture is not of all that was asked", () => {
    const all = (step: string, asked: When) => showsAll({ step }, asked, fit({ step }, asked));
    for (const step of ["P1D", "PT10M"]) {
      expect(all(step, dayWindow("2026-12-13"))).toBe(true);
      expect(all(step, minuteWindow("2026-12-14T18:37Z"))).toBe(true);
      expect(all(step, week)).toBe(false);
      expect(all(step, last24)).toBe(false);
    }
    // An hour of one day is in the picture of that day, but not in one slot.
    const hour = minuteWindow("2026-12-14T18:37Z", 60);
    expect([all("P1D", hour), all("PT10M", hour)]).toEqual([true, false]);
    // The picture of a month or a year stands for all the days in it.
    const overNewYear = dayWindow("2027-01-02", 7);
    expect([all("P1M", week), all("P1M", dayWindow("2026-12-02", 7))]).toEqual([true, false]);
    expect([all("P1Y", dayWindow("2026-12-02", 7)), all("P1Y", overNewYear)]).toEqual([true, false]);
    expect(all("P8D", week)).toBe(false);
  });
  it("leaves nothing out when it does not change with time", () => {
    expect(showsAll(undefined, week, fit(undefined, week))).toBe(true);
  });
});

describe("a layer that takes a window", () => {
  const all = (time: TimeTemplate, asked: When) => showsAll(time, asked, fit(time, asked));
  it("gets it as it is when it can show that length", () => {
    expect(fit(days(1, 10), week)).toBe(week);
    expect(fit(both, week)).toBe(week);
    expect(fit(minutes(60, 1440), last24)).toBe(last24);
    expect(all(minutes(60, 1440), last24)).toBe(true);
  });
  it("shows the nearest length that it can, which is not what was asked", () => {
    expect(fit(days(1, 5), week)).toEqual(dayWindow("2026-12-13", 5));
    expect(fit(days(10, 31), week)).toEqual(dayWindow("2026-12-13", 10));
    expect(fit(both, last24)).toEqual(minuteWindow(last24.end, 720));
    expect([all(days(1, 5), week), all(days(10, 31), week), all(both, last24)]).toEqual([
      false,
      false,
      false,
    ]);
  });
  it("shows the days that minutes touch when it only knows days", () => {
    expect(fit(days(1, 10), last24)).toEqual(dayWindow("2026-12-14", 2));
    expect(all(days(1, 10), last24)).toBe(false);
    // One day has as many minutes, but not the same ones: only the hours of the 14th show.
    expect(fit(days(1, 1), last24)).toEqual(dayWindow("2026-12-14"));
    expect(all(days(1, 1), last24)).toBe(false);
    expect(all(days(1, 1), minuteWindow("2026-12-13T23:59Z", 1440))).toBe(true);
    // One slot is a choice of day for every daily layer.
    expect(fit(days(1, 10), minuteWindow("2026-12-14T18:30Z"))).toEqual(dayWindow("2026-12-14"));
    expect(all(days(1, 10), minuteWindow("2026-12-14T18:30Z"))).toBe(true);
  });
  it("shows the last minutes of days when it only knows minutes", () => {
    const last = minuteWindow("2026-12-13T23:59Z", 1440);
    expect(fit(minutes(10, 1440), dayWindow("2026-12-13"))).toEqual(last);
    expect(fit(minutes(10, 1440), week)).toEqual(last);
    expect(all(minutes(10, 1440), dayWindow("2026-12-13"))).toBe(true);
    expect(all(minutes(10, 1440), week)).toBe(false);
  });
  it("ends the latest day at its newest step, by the clock that it is given", () => {
    const today = dayWindow("2026-12-14");
    const at = (time: string) => layerWindow(minutes(10, 1440), today, new Date(time));
    expect(at("2026-12-14T18:37:00Z")).toEqual(minuteWindow("2026-12-14T18:30Z", 1440));
    expect(at("2026-12-14T18:39:59Z")).toEqual(minuteWindow("2026-12-14T18:30Z", 1440));
    expect(at("2026-12-14T18:40:00Z")).toEqual(minuteWindow("2026-12-14T18:40Z", 1440));
  });
  it("leaves something out of a day that goes on: its minutes begin the day before and end too soon", () => {
    const today = dayWindow("2026-12-14");
    const allAt = (time: string) =>
      showsAll(minutes(10, 1440), today, layerWindow(minutes(10, 1440), today, new Date(time)));
    expect(allAt("2026-12-14T18:37:00Z")).toBe(false);
    expect(allAt("2026-12-14T23:59:00Z")).toBe(false); // the newest step is 23:50
    expect(allAt("2026-12-15T18:37:00Z")).toBe(true);
    // Drawn while the day went on, and looked at later.
    expect(showsAll(minutes(10, 1440), today, minuteWindow("2026-12-14T23:59Z", 1440))).toBe(true);
    expect(showsAll(minutes(10, 1440), today, minuteWindow("2026-12-13T23:59Z", 1440))).toBe(false);
    expect(showsAll(minutes(10, 720), today, minuteWindow("2026-12-14T23:59Z", 720))).toBe(false);
  });
});

describe("for any window and any layer", () => {
  const range = (lo: number, hi: number) =>
    fc.tuple(fc.integer({ min: lo, max: hi }), fc.integer({ min: lo, max: hi })).map(([a, b]) => ({
      min: Math.min(a, b),
      max: Math.max(a, b),
    }));
  const taken = fc
    .record({ day: range(1, 31), minute: range(10, 1440) }, { requiredKeys: [] })
    .filter((w) => w.day !== undefined || w.minute !== undefined);
  it("shows a length that its config accepts, not after what was asked for", async () => {
    await fc.assert(
      fc.property(windows, nows, taken, (raw, at, window) => {
        const when = clampWindow(raw, at);
        const out = layerWindow({ step: "PT10M", window }, when, at);
        const accepted = window[out.unit];
        expect(accepted).toBeDefined();
        // Next to the first day there is, a window cannot start any earlier.
        expect(lengthOf(out)).toBeGreaterThanOrEqual(accepted?.min ?? 0);
        expect(lengthOf(out)).toBeLessThanOrEqual(accepted?.max ?? 0);
        // A UTC day that has begun is not the future, whatever day it is for the user.
        const latest = out.unit === "day" ? todayUtc(at) : toInstant(at);
        expect([out.end, latest].sort()[1]).toBe(latest);
        // As minutes the latest day ends now. West of Greenwich that can be in the UTC day after it.
        const runsOn = when.unit === "day" && when.end === latestDate(at) ? [todayUtc(at)] : [];
        if (endDay(when) > "1000-02-01") expect([endDay(when), ...runsOn]).toContain(endDay(out));
        // What it shows is something it can show.
        expect(layerWindow({ step: "PT10M", window }, out, at)).toBe(out);
        expect(showsAll({ step: "PT10M", window }, out, out)).toBe(true);
      }),
    );
  });
});
