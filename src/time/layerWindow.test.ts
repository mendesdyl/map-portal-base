import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { latestDate, todayUtc, toInstant } from "../core/dates";
import type { LayerSource, TimeTemplate, When } from "../core/types";
import { nows, windows } from "./fixtures/windows";
import { layerWindow, shownWindow } from "./layerWindow";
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
      expect(fit(time, week)).toEqual({ when: dayWindow("2026-12-13"), exact: true });
      expect(fit(time, last24)).toEqual({ when: dayWindow("2026-12-14"), exact: true });
    }
  });
  it("shows the slot at the end when its step is shorter than a day", () => {
    const shown = (step: string, when: When) => fit({ step }, when).when;
    expect(shown("PT10M", last24)).toEqual(minuteWindow("2026-12-14T18:30Z"));
    expect(shown("PT1H", minuteWindow("2026-12-14T18:37Z"))).toEqual(minuteWindow("2026-12-14T18:00Z"));
    // Old links of such a layer without a time open on 00:00.
    expect(shown("PT10M", week)).toEqual(minuteWindow("2026-12-13T00:00Z"));
  });
});

describe("a layer that takes a window", () => {
  it("gets it as it is when it can show that length", () => {
    expect(fit(days(1, 10), week)).toEqual({ when: week, exact: true });
    expect(fit(both, week).when).toBe(week);
    expect(fit(minutes(60, 1440), last24)).toEqual({ when: last24, exact: true });
  });
  it("shows the nearest length that it can, and says that this is not what was asked", () => {
    expect(fit(days(1, 5), week)).toEqual({ when: dayWindow("2026-12-13", 5), exact: false });
    expect(fit(days(10, 31), week)).toEqual({ when: dayWindow("2026-12-13", 10), exact: false });
    expect(fit(both, last24)).toEqual({ when: minuteWindow(last24.end, 720), exact: false });
  });
  it("shows the days that minutes touch when it only knows days", () => {
    expect(fit(days(1, 10), last24)).toEqual({ when: dayWindow("2026-12-14", 2), exact: false });
    // One day has as many minutes, but not the same ones: only the hours of the 14th show.
    expect(fit(days(1, 1), last24)).toEqual({ when: dayWindow("2026-12-14"), exact: false });
    expect(fit(days(1, 1), minuteWindow("2026-12-13T23:59Z", 1440)).exact).toBe(true);
    // One slot is a choice of day for every daily layer.
    expect(fit(days(1, 10), minuteWindow("2026-12-14T18:30Z"))).toEqual({
      when: dayWindow("2026-12-14"),
      exact: true,
    });
  });
  it("shows the last minutes of days when it only knows minutes", () => {
    const all = minutes(10, 1440);
    expect(fit(all, dayWindow("2026-12-13"))).toEqual({
      when: minuteWindow("2026-12-13T23:59Z", 1440),
      exact: true,
    });
    expect(fit(all, week)).toEqual({ when: minuteWindow("2026-12-13T23:59Z", 1440), exact: false });
  });
  it("ends today at its newest step, so that all who ask within it mean the same window", () => {
    const today = dayWindow("2026-12-14");
    const at = (time: string) => layerWindow(minutes(10, 1440), today, new Date(`2026-12-14T${time}Z`)).when;
    expect(at("18:37:00")).toEqual(minuteWindow("2026-12-14T18:30Z", 1440));
    expect(at("18:39:59")).toEqual(at("18:30:00"));
  });
});

describe("shownWindow", () => {
  const source = { type: "xyz-time", time: days(1, 31) } as unknown as LayerSource;
  it("is the layer's own when it is pinned, else the portal's", () => {
    const pin = dayWindow("2026-11-01", 3);
    expect(shownWindow(source, { when: pin }, { when: week }, now).when).toEqual(pin);
    expect(shownWindow(source, {}, { when: week }, now).when).toEqual(week);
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
        const accepted = window[out.when.unit];
        expect(accepted).toBeDefined();
        // Next to the first day there is, a window cannot start any earlier.
        expect(lengthOf(out.when)).toBeGreaterThanOrEqual(accepted?.min ?? 0);
        expect(lengthOf(out.when)).toBeLessThanOrEqual(accepted?.max ?? 0);
        // A UTC day that has begun is not the future, whatever day it is for the user.
        const latest = out.when.unit === "day" ? todayUtc(at) : toInstant(at);
        expect([out.when.end, latest].sort()[1]).toBe(latest);
        // As minutes the latest day ends now. West of Greenwich that can be in the UTC day after it.
        const runsOn = when.unit === "day" && when.end === latestDate(at) ? [todayUtc(at)] : [];
        if (endDay(when) > "1000-02-01") expect([endDay(when), ...runsOn]).toContain(endDay(out.when));
        // What it shows is something it can show.
        expect(layerWindow({ step: "PT10M", window }, out.when, at)).toEqual({ when: out.when, exact: true });
      }),
    );
  });
});
