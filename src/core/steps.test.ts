import { describe, expect, it } from "vitest";
import {
  atLatest,
  finestStep,
  isSubDaily,
  latestSlot,
  parseStep,
  slotsOfDay,
  snapStateTime,
  snapDateTime,
  snapToStep,
  stepDate,
} from "./steps";
import type { AppState, Config, LayerConfig } from "./types";

describe("parseStep", () => {
  it("parses dates and times", () => {
    expect(parseStep("P1D")).toEqual({ months: 0, days: 1, minutes: 0 });
    expect(parseStep("P1W")).toEqual({ months: 0, days: 7, minutes: 0 });
    expect(parseStep("P1M")).toEqual({ months: 1, days: 0, minutes: 0 });
    expect(parseStep("P1Y")).toEqual({ months: 12, days: 0, minutes: 0 });
    expect(parseStep("PT10M")).toEqual({ months: 0, days: 0, minutes: 10 });
    expect(parseStep("PT1H")).toEqual({ months: 0, days: 0, minutes: 60 });
  });
  it("rejects junk", () => {
    expect(parseStep("P")).toBeNull();
    expect(parseStep("PT")).toBeNull();
    expect(parseStep("1D")).toBeNull();
    expect(parseStep("P0D")).toBeNull();
  });
  it("detects sub-daily", () => {
    expect(isSubDaily(parseStep("PT10M")!)).toBe(true);
    expect(isSubDaily(parseStep("P1D")!)).toBe(false);
  });
});

describe("stepDate", () => {
  const max = new Date("2026-12-14T12:00:00Z");
  it("steps days, months and minutes", () => {
    expect(stepDate("2026-12-10", null, parseStep("P1D")!, 1, max)).toEqual({
      date: "2026-12-11",
      time: null,
    });
    expect(stepDate("2026-10-31", null, parseStep("P1M")!, 1, max)).toEqual({
      date: "2026-11-30",
      time: null,
    });
    expect(stepDate("2026-12-14", "00:00", parseStep("PT10M")!, -1, max)).toEqual({
      date: "2026-12-13",
      time: "23:50",
    });
  });
  it("never passes the max date", () => {
    expect(stepDate("2026-12-14", null, parseStep("P1D")!, 1, max).date).toBe("2026-12-14");
    expect(stepDate("2026-12-10", null, parseStep("P8D")!, 1, max).date).toBe("2026-12-14");
  });
});

describe("finestStep", () => {
  const layer = (id: string, step: string): LayerConfig => ({
    id,
    title: id,
    group: "g",
    kind: "imagery",
    status: "active",
    source: {
      type: "xyz-time",
      url: "u",
      projection: "EPSG:3857",
      tileSize: 256,
      minZoom: 0,
      maxZoom: 9,
      time: { step },
    },
  });
  const config = {
    layers: new Map([
      ["a", layer("a", "P1D")],
      ["g", layer("g", "PT10M")],
    ]),
  } as unknown as Config;
  const state = (ids: string[], pinned = false) =>
    ({
      layers: ids.map((id, i) => ({
        uid: String(i),
        id,
        opacity: 1,
        visible: true,
        ...(pinned ? { date: "2026-01-01" } : {}),
      })),
    }) as unknown as AppState;
  it("picks the finest step of live layers", () => {
    expect(finestStep(state(["a", "g"]), config)).toEqual({ months: 0, days: 0, minutes: 10 });
  });
  it("ignores date-pinned layers and defaults to a day", () => {
    expect(finestStep(state(["g"], true), config)).toEqual({ months: 0, days: 1, minutes: 0 });
  });
});

describe("stepping stops at now", () => {
  const now = new Date("2026-12-14T09:35:00Z");
  it("does not step a sub-daily time past the current time", () => {
    const step = parseStep("PT10M")!;
    // 09:35 now: the newest 10-minute slot is 09:30, never 09:40 and never an off-grid 09:35.
    expect(stepDate("2026-12-14", "09:20", step, 1, now)).toEqual({ date: "2026-12-14", time: "09:30" });
    expect(stepDate("2026-12-14", "09:30", step, 1, now)).toEqual({ date: "2026-12-14", time: "09:30" });
    expect(atLatest("2026-12-14", "09:20", step, now)).toBe(false);
    expect(atLatest("2026-12-14", "09:30", step, now)).toBe(true);
    expect(atLatest("2026-12-14", "09:35", step, now)).toBe(true);
  });
  it("is at latest on today for daily steps, and not before", () => {
    const day = parseStep("P1D")!;
    expect(atLatest("2026-12-14", null, day, now)).toBe(true);
    expect(atLatest("2026-12-13", null, day, now)).toBe(false);
  });
});

describe("slot grid", () => {
  const ten = parseStep("PT10M")!;
  const hour = parseStep("PT1H")!;
  it("snaps times down to the step", () => {
    expect(snapToStep("12:07", ten)).toBe("12:00");
    expect(snapToStep("12:59", ten)).toBe("12:50");
    expect(snapToStep("12:40", hour)).toBe("12:00");
    expect(snapToStep("12:40", parseStep("P1D")!)).toBe("12:40");
  });
  it("lists the slots of a day", () => {
    expect(slotsOfDay(ten)).toHaveLength(144);
    expect(slotsOfDay(hour)).toHaveLength(24);
    expect(slotsOfDay(hour).at(-1)).toBe("23:00");
    expect(slotsOfDay(parseStep("P1D")!)).toEqual([]);
  });
  it("snaps and clamps together", () => {
    const now = new Date("2026-12-14T09:35:00Z");
    expect(snapDateTime("2026-12-14", "12:00", ten, now)).toEqual({ date: "2026-12-14", time: "09:30" });
    expect(snapDateTime("2026-12-20", "00:00", ten, now)).toEqual({ date: "2026-12-14", time: "00:00" });
    expect(snapDateTime("2026-12-10", "12:07", hour, now)).toEqual({ date: "2026-12-10", time: "12:00" });
  });
  it("keeps a chosen time when only daily layers are active (it applies once a sub-daily layer is added)", () => {
    const now = new Date("2026-12-14T09:35:00Z");
    const day = parseStep("P1D")!;
    expect(snapDateTime("2026-12-10", "18:20", day, now)).toEqual({ date: "2026-12-10", time: "18:20" });
    expect(snapDateTime("2026-12-14", "18:20", day, now)).toEqual({ date: "2026-12-14", time: "09:35" });
  });
  it("steps an off-grid time to the next slot", () => {
    const now = new Date("2026-12-14T23:00:00Z");
    expect(stepDate("2026-12-10", "12:07", ten, 1, now)).toEqual({ date: "2026-12-10", time: "12:10" });
    expect(stepDate("2026-12-10", "12:07", ten, -1, now)).toEqual({ date: "2026-12-10", time: "11:50" });
    expect(stepDate("2026-12-10", "12:30", hour, 1, now)).toEqual({ date: "2026-12-10", time: "13:00" });
  });
  it("crosses midnight both ways", () => {
    const now = new Date("2026-12-14T23:00:00Z");
    expect(stepDate("2026-12-10", "23:50", ten, 1, now)).toEqual({ date: "2026-12-11", time: "00:00" });
    expect(stepDate("2026-12-10", "00:00", hour, -1, now)).toEqual({ date: "2026-12-09", time: "23:00" });
  });
  it("latestSlot is now minus the lag, snapped, across midnight", () => {
    expect(latestSlot(ten, 60, new Date("2026-12-14T23:48:00Z"))).toEqual({
      date: "2026-12-14",
      time: "22:40",
    });
    expect(latestSlot(ten, 60, new Date("2026-12-14T00:20:00Z"))).toEqual({
      date: "2026-12-13",
      time: "23:20",
    });
    expect(latestSlot(hour, 180, new Date("2026-12-14T23:48:00Z"))).toEqual({
      date: "2026-12-14",
      time: "20:00",
    });
    expect(latestSlot(ten, 0, new Date("2026-12-14T09:35:00Z"))).toEqual({
      date: "2026-12-14",
      time: "09:30",
    });
  });
});

describe("snapStateTime", () => {
  const cfg = {
    layers: new Map([
      ["g", { id: "g", source: { type: "xyz-time", time: { step: "PT10M" } } }],
      ["d", { id: "d", source: { type: "gibs-wmts", time: { step: "P1D" } } }],
    ]),
  } as unknown as Config;
  const s = (id: string, time: string | null, date = "2026-12-14") =>
    ({ date, time, layers: [{ uid: "u", id, opacity: 1, visible: true }] }) as unknown as AppState;
  const now = new Date("2026-12-14T12:34:00Z");
  it("snaps and clamps a URL time to the finest layer's slots", () => {
    expect(snapStateTime(s("g", "23:50"), cfg, now).time).toBe("12:30");
    expect(snapStateTime(s("g", "10:07", "2026-12-10"), cfg, now).time).toBe("10:00");
  });
  it("leaves daily states and null times alone", () => {
    const daily = s("d", "10:07");
    expect(snapStateTime(daily, cfg, now)).toBe(daily);
    const none = s("g", null);
    expect(snapStateTime(none, cfg, now)).toBe(none);
  });
});
