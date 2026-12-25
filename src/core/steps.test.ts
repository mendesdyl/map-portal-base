import { describe, expect, it } from "vitest";
import { dayWindow, minuteWindow } from "../time/window";
import {
  finestStep,
  isSubDaily,
  latestSlot,
  parseStep,
  slotAt,
  slotsOfDay,
  snapStateTime,
  snapToStep,
  stepWhen,
  windowAt,
} from "./steps";
import type { AppState, Config, LayerConfig, TimeTemplate, When } from "./types";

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

describe("stepWhen", () => {
  const max = new Date("2026-12-14T12:00:00Z");
  it("steps days, months and minutes", () => {
    expect(stepWhen(dayWindow("2026-12-10"), parseStep("P1D")!, 1, max)).toEqual(dayWindow("2026-12-11"));
    expect(stepWhen(dayWindow("2026-10-31"), parseStep("P1M")!, 1, max)).toEqual(dayWindow("2026-11-30"));
    expect(stepWhen(minuteWindow("2026-12-14T00:00Z"), parseStep("PT10M")!, -1, max)).toEqual(
      minuteWindow("2026-12-13T23:50Z"),
    );
  });
  it("never passes the max date", () => {
    expect(stepWhen(dayWindow("2026-12-14"), parseStep("P1D")!, 1, max)).toEqual(dayWindow("2026-12-14"));
    expect(stepWhen(dayWindow("2026-12-10"), parseStep("P8D")!, 1, max)).toEqual(dayWindow("2026-12-14"));
  });
  it("keeps the length", () => {
    expect(stepWhen(dayWindow("2026-12-10", 7), parseStep("P1D")!, -1, max)).toEqual(
      dayWindow("2026-12-09", 7),
    );
    expect(stepWhen(minuteWindow("2026-12-10T12:00Z", 1440), parseStep("PT1H")!, 1, max)).toEqual(
      minuteWindow("2026-12-10T13:00Z", 1440),
    );
    expect(stepWhen(minuteWindow("2026-12-10T12:00Z", 1440), parseStep("P1D")!, 1, max)).toEqual(
      minuteWindow("2026-12-11T12:00Z", 1440),
    );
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
        ...(pinned ? { when: dayWindow("2026-01-01") } : {}),
      })),
    }) as unknown as AppState;
  it("picks the finest step of live layers", () => {
    expect(finestStep(state(["a", "g"]), config)).toEqual({ months: 0, days: 0, minutes: 10 });
  });
  it("ignores pinned layers and defaults to a day", () => {
    expect(finestStep(state(["g"], true), config)).toEqual({ months: 0, days: 1, minutes: 0 });
  });
});

describe("stepping stops at now", () => {
  const now = new Date("2026-12-14T09:35:00Z");
  it("does not step a sub-daily time past the current time", () => {
    const next = (at: string) => stepWhen(minuteWindow(at), parseStep("PT10M")!, 1, now).end;
    // 09:35 now: the newest 10-minute slot is 09:30, never 09:40 and never an off-grid 09:35.
    expect(next("2026-12-14T09:20Z")).toBe("2026-12-14T09:30Z");
    expect(next("2026-12-14T09:30Z")).toBe("2026-12-14T09:30Z");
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
    expect(slotAt("2026-12-14T12:00Z", ten, now)).toBe("2026-12-14T09:30Z");
    expect(slotAt("2026-12-20T00:00Z", ten, now)).toBe("2026-12-14T09:30Z");
    expect(slotAt("2026-12-10T12:07Z", hour, now)).toBe("2026-12-10T12:00Z");
  });
  it("steps an off-grid time to the next slot", () => {
    const now = new Date("2026-12-14T23:00:00Z");
    const from = (at: string, step: typeof ten, dir: 1 | -1) =>
      stepWhen(minuteWindow(at), step, dir, now).end;
    expect(from("2026-12-10T12:07Z", ten, 1)).toBe("2026-12-10T12:10Z");
    expect(from("2026-12-10T12:07Z", ten, -1)).toBe("2026-12-10T11:50Z");
    expect(from("2026-12-10T12:30Z", hour, 1)).toBe("2026-12-10T13:00Z");
  });
  it("crosses midnight both ways", () => {
    const now = new Date("2026-12-14T23:00:00Z");
    expect(stepWhen(minuteWindow("2026-12-10T23:50Z"), ten, 1, now).end).toBe("2026-12-11T00:00Z");
    expect(stepWhen(minuteWindow("2026-12-10T00:00Z"), hour, -1, now).end).toBe("2026-12-09T23:00Z");
  });
  it("latestSlot is now minus the lag, snapped, across midnight", () => {
    const newest = (step: typeof ten, lag: number, now: string) => latestSlot(step, lag, new Date(now));
    expect(newest(ten, 60, "2026-12-14T23:48:00Z")).toBe("2026-12-14T22:40Z");
    expect(newest(ten, 60, "2026-12-14T00:20:00Z")).toBe("2026-12-13T23:20Z");
    expect(newest(hour, 180, "2026-12-14T23:48:00Z")).toBe("2026-12-14T20:00Z");
    expect(newest(ten, 0, "2026-12-14T09:35:00Z")).toBe("2026-12-14T09:30Z");
  });
});

/** Layers "slot", "hours" (minutes only) and "daily", as a config and as a state with some of them. */
const timed: Readonly<Record<string, TimeTemplate>> = {
  slot: { step: "PT10M" },
  hours: { step: "PT10M", window: { minute: { min: 60, max: 1440 } } },
  daily: { step: "P1D" },
};
const timedConfig = {
  layers: new Map(
    Object.entries(timed).map(([id, time]) => [id, { id, source: { type: "xyz-time", time } }]),
  ),
} as unknown as Config;
const stateOf = (when: When, ...ids: string[]) =>
  ({ when, layers: ids.map((id) => ({ uid: id, id, opacity: 1, visible: true })) }) as unknown as AppState;

describe("snapStateTime", () => {
  const now = new Date("2026-12-14T12:34:00Z");
  const snapped = (s: AppState) => snapStateTime(s, timedConfig, now);
  it("snaps and clamps a URL time to the finest layer's slots", () => {
    expect(snapped(stateOf(minuteWindow("2026-12-14T23:50Z"), "slot")).when.end).toBe("2026-12-14T12:30Z");
    expect(snapped(stateOf(minuteWindow("2026-12-10T10:07Z", 90), "slot", "hours")).when).toEqual(
      minuteWindow("2026-12-10T10:00Z", 90),
    );
  });
  it("leaves days, daily layers and windows that no slot has to match alone", () => {
    for (const s of [
      stateOf(minuteWindow("2026-12-10T10:07Z"), "daily"),
      stateOf(dayWindow("2026-12-14"), "slot"),
      stateOf(minuteWindow("2026-12-14T12:33Z", 1440), "hours"),
    ])
      expect(snapped(s)).toBe(s);
  });
});

describe("windowAt", () => {
  const now = new Date("2026-12-14T12:34:00Z");
  const at = (s: AppState, end: string) => windowAt(s, timedConfig, end, now);
  it("turns a day into the slot, or into 24 hours where a layer takes minutes", () => {
    const day = dayWindow("2026-12-14");
    expect(at(stateOf(day, "slot"), "2026-12-14T10:00Z")).toEqual(minuteWindow("2026-12-14T10:00Z"));
    expect(at(stateOf(day, "slot", "hours"), "2026-12-14T10:00Z")).toEqual(
      minuteWindow("2026-12-14T10:00Z", 1440),
    );
  });
  it("keeps the length of a window that has minutes, and the days when it gets a day", () => {
    expect(at(stateOf(minuteWindow("2026-12-10T10:00Z", 180), "hours"), "2026-12-14T10:00Z")).toEqual(
      minuteWindow("2026-12-14T10:00Z", 180),
    );
    expect(at(stateOf(dayWindow("2026-12-10", 7), "slot"), "2026-12-12")).toEqual(dayWindow("2026-12-12", 7));
  });
});
