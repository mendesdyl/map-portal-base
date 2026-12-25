import { describe, expect, it } from "vitest";
import { dayWindow, minuteWindow } from "../time/window";
import {
  atTime,
  COLLAPSED_KEY,
  compactQuery,
  fromHiddenWithValue,
  fromToggleLabel,
  fromValue,
  isCollapsed,
  gainedSubDaily,
  initialFromOpen,
  lengthFrom,
  lengthOptions,
  lengthValue,
  neighbour,
  pillLabel,
  pillText,
  readCollapsed,
  settled,
  shownTime,
  showsTime,
  windowFrom,
  writeCollapsed,
  type SlotsOn,
} from "./dateBar";
import type { AppState, Config, TimeTemplate, When } from "./types";

const day = dayWindow("2026-12-13");
const week = dayWindow("2026-12-13", 7);
const slot = minuteWindow("2026-12-13T12:10Z");
const now = new Date("2026-12-14T18:37:00Z");

describe("date bar From control", () => {
  it("opens on load only for several days, and only when nothing else shows the length", () => {
    expect([day, slot, week].map((w) => initialFromOpen(w, false))).toEqual([false, false, true]);
    expect(initialFromOpen(week, true)).toBe(false);
  });
  it("names the toggle with the hidden value", () => {
    expect(fromToggleLabel(false, day)).toBe("Show From date");
    expect(fromToggleLabel(false, week)).toBe("Show From date (2026-12-07)");
    expect(fromToggleLabel(true, week)).toBe("Hide From date");
  });
  it("flags a hidden value", () => {
    expect(fromHiddenWithValue(false, week)).toBe(true);
    expect(fromHiddenWithValue(true, week)).toBe(false);
    expect(fromHiddenWithValue(false, day)).toBe(false);
  });
  it("gives the days from there to the end, within 1 and 31", () => {
    expect(windowFrom(day, "2026-12-07", day, now)).toEqual(week);
    expect(windowFrom(slot, "2026-12-07", slot, now)).toEqual(week);
    expect(windowFrom(week, "2026-12-12", slot, now)).toEqual(dayWindow("2026-12-13", 2));
    expect(windowFrom(day, "2025-01-01", day, now)).toEqual(dayWindow("2026-12-13", 31));
    expect([fromValue(week), fromValue(day), fromValue(slot)]).toEqual(["2026-12-07", "", ""]);
  });
  it("leaves the window alone while it makes no range and there is none", () => {
    const last24 = minuteWindow("2026-12-13T18:30Z", 1440);
    for (const w of [day, slot, last24])
      for (const from of [null, "2026-12-13", "2026-12-20"]) expect(windowFrom(w, from, w, now)).toBe(w);
  });
  it("taking the range away brings back what was there before it, on the day it ends on now", () => {
    const last24 = minuteWindow("2026-12-01T18:30Z", 1440);
    for (const from of [null, "2026-12-13", "2026-12-20"]) {
      expect(windowFrom(week, from, slot, now)).toEqual(slot);
      expect(windowFrom(week, from, last24, now)).toEqual(minuteWindow("2026-12-13T18:30Z", 1440));
      expect(windowFrom(week, from, dayWindow("2026-12-01"), now)).toEqual(day);
      expect(windowFrom(week, from, null, now)).toEqual(day); // the link had the range
    }
    // Never in the future.
    const evening = minuteWindow("2026-12-01T23:50Z");
    expect(windowFrom(dayWindow("2026-12-14", 7), null, evening, now)).toEqual(
      minuteWindow("2026-12-14T18:37Z"),
    );
  });
});

const times: Readonly<Record<string, TimeTemplate>> = {
  daily: { step: "P1D" },
  monthly: { step: "P1M" },
  slot: { step: "PT10M" },
  days: { step: "P1D", window: { day: { min: 1, max: 10 } } },
  hours: { step: "PT10M", window: { minute: { min: 60, max: 1440 } } },
  both: { step: "PT10M", window: { day: { min: 1, max: 31 }, minute: { min: 10, max: 1440 } } },
};
const config = {
  layers: new Map(
    Object.entries(times).map(([id, time]) => [id, { id, source: { type: "xyz-time", time } }]),
  ),
} as unknown as Config;
const on = (when: When, ...ids: string[]) =>
  ({ when, layers: ids.map((id) => ({ uid: id, id, opacity: 1, visible: true })) }) as unknown as AppState;
const unknown = () => null;

describe("the lengths on offer", () => {
  const values = (when: When, ...ids: string[]) =>
    lengthOptions(on(when, ...ids), config).map((o) => o.value);
  it("are there only when a layer that follows the window takes one", () => {
    expect(values(day, "daily", "slot")).toEqual([]);
    const pinned = on(day, "days");
    expect(lengthOptions({ ...pinned, layers: [{ ...pinned.layers[0]!, when: day }] }, config)).toEqual([]);
  });
  it("are those that some layer can show, with the longest one it can", () => {
    expect(values(day, "days")).toEqual(["1 day", "2 day", "3 day", "5 day", "7 day", "10 day"]);
    expect(values(slot, "hours")).toEqual([
      "10 minute", // in use, though the layer cannot show it
      "60 minute",
      "180 minute",
      "360 minute",
      "720 minute",
      "1440 minute",
    ]);
    expect(values(dayWindow("2026-12-13", 4), "days")).toContain("4 day");
    expect(values(day, "days", "both").at(-1)).toBe("31 day");
  });
  it("are written for people", () => {
    const labels = lengthOptions(on(day, "both"), config).map((o) => o.label);
    expect(labels).toEqual(expect.arrayContaining(["30 minutes", "24 hours", "1 day", "7 days"]));
  });
  it("change the length and keep the end, and 24 hours of today end now", () => {
    expect(lengthFrom(day, "7 day", now)).toEqual(week);
    expect(lengthFrom(slot, "60 minute", now)).toEqual(minuteWindow("2026-12-13T12:10Z", 60));
    expect(lengthFrom(dayWindow("2026-12-14"), "1440 minute", now)).toEqual(
      minuteWindow("2026-12-14T18:37Z", 1440),
    );
    expect(lengthValue(week)).toBe("7 day");
  });
});

describe("the step from one window to the next", () => {
  const next = (s: AppState, dir: 1 | -1, slotsOn: SlotsOn = unknown) =>
    neighbour(s, config, dir, slotsOn, now);
  it("goes by the finest layer, and stops at today", () => {
    expect(next(on(week, "days", "monthly"), 1)).toEqual(dayWindow("2026-12-14", 7));
    expect(next(on(dayWindow("2026-12-14", 7), "days"), 1)).toBeNull();
    expect(next(on(day, "monthly"), -1)).toEqual(dayWindow("2026-11-13"));
  });
  it("goes to the slots that have a file", () => {
    const files: SlotsOn = (d) => (d === "2026-12-13" ? ["12:10", "15:00"] : []);
    expect(next(on(slot, "slot"), 1, files)).toEqual(minuteWindow("2026-12-13T15:00Z"));
    expect(next(on(minuteWindow("2026-12-13T15:00Z"), "slot"), 1, files)).toBeNull();
  });
  it("moves a window of minutes by the step, from wherever it ends", () => {
    const s = on(minuteWindow("2026-12-14T18:30Z", 1440), "hours");
    expect(next(s, -1)).toEqual(minuteWindow("2026-12-14T18:20Z", 1440));
    expect(next(s, 1)).toEqual(minuteWindow("2026-12-14T18:37Z", 1440));
    expect(next({ ...s, when: minuteWindow("2026-12-14T18:37Z", 1440) }, 1)).toBeNull();
  });
  it("goes by days in a window of days, even beside slots", () => {
    expect(next(on(week, "days", "slot"), -1)).toEqual(dayWindow("2026-12-12", 7));
    expect(next(on(day, "both"), -1)).toEqual(dayWindow("2026-12-12"));
  });
});

describe("hours and minutes", () => {
  it("show for slots and for a window of minutes", () => {
    expect(showsTime(on(day, "slot"), config)).toBe(true);
    expect(showsTime(on(slot, "both"), config)).toBe(true);
    expect(showsTime(on(day, "both", "daily"), config)).toBe(false);
    expect(showsTime(on(slot, "daily"), config)).toBe(false);
  });
  it("stand on a slot only where slots count", () => {
    const off = minuteWindow("2026-12-14T18:37Z", 60);
    expect(shownTime(on(off, "hours", "slot"), config)).toBe("18:30");
    expect(shownTime(on(off, "hours"), config)).toBe("18:37");
    expect(shownTime(on(day, "slot"), config)).toBe("00:00");
  });
  it("move the end, never past now", () => {
    const set = (s: AppState, time: string) => atTime(s, config, time, now);
    expect(set(on(day, "slot"), "09:20")).toEqual(minuteWindow("2026-12-13T09:20Z"));
    expect(set(on(dayWindow("2026-12-14"), "slot"), "20:00")).toEqual(minuteWindow("2026-12-14T18:30Z"));
    expect(set(on(minuteWindow("2026-12-14T10:00Z", 60), "hours"), "20:00")).toEqual(
      minuteWindow("2026-12-14T18:37Z", 60),
    );
  });
});

describe("where the window settles", () => {
  const settle = (s: AppState, slotsOn: SlotsOn = unknown) => settled(s, config, slotsOn, now);
  it("is the day at the end when no layer uses hours and minutes", () => {
    expect(settle(on(slot, "daily"))).toEqual(day);
    expect(settle(on(minuteWindow("2026-12-13T12:10Z", 1440), "days"))).toEqual(day);
    expect(settle(on(slot))).toEqual(day);
  });
  it("is the nearest slot that has a file, an earlier one first", () => {
    expect(settle(on(slot, "slot"), () => ["11:00", "12:20"])).toEqual(minuteWindow("2026-12-13T11:00Z"));
    expect(settle(on(day, "slot"), () => ["03:00"])).toEqual(minuteWindow("2026-12-13T03:00Z"));
  });
  it("stays where it is on a day without files, on an unknown day, and on 00:00 that exists", () => {
    for (const s of [on(slot, "slot"), on(day, "slot")]) {
      expect(settle(s, () => [])).toBe(s.when);
      expect(settle(s)).toBe(s.when);
    }
    expect(settle(on(day, "slot"), () => ["00:00"])).toBe(day);
  });
  it("leaves several days alone, and minutes that no slot has to match", () => {
    const off = minuteWindow("2026-12-14T18:37Z", 1440);
    expect(settle(on(week, "days", "slot"), () => ["03:00"])).toBe(week);
    expect(settle(on(off, "hours"), () => ["03:00"])).toBe(off);
  });
});

describe("collapsed pill", () => {
  it("shows the time only for sub-daily layers, and the length of a longer window", () => {
    expect(pillText(slot, false)).toBe("2026-12-13");
    expect(pillText(day, true)).toBe("2026-12-13");
    expect(pillText(slot, true)).toBe("2026-12-13 12:10");
    expect(pillText(week, false)).toBe("7 days to 2026-12-13");
    expect(pillText(minuteWindow("2026-12-13T12:10Z", 1440), true)).toBe("24 hours to 2026-12-13 12:10");
  });
  it("has a name that starts with its visible text", () => {
    expect(pillLabel("2026-12-13 12:10", true)).toBe("2026-12-13 12:10 UTC, show date bar");
    expect(pillLabel("2026-12-13", false).startsWith("2026-12-13")).toBe(true);
  });
  it("remembers the preference and survives broken storage", () => {
    const m = new Map<string, string>();
    const store = {
      getItem: (k: string) => m.get(k) ?? null,
      setItem: (k: string, v: string) => void m.set(k, v),
      removeItem: (k: string) => void m.delete(k),
    };
    expect(readCollapsed(store)).toBe(false);
    writeCollapsed(store, true);
    expect(m.get(COLLAPSED_KEY)).toBe("1");
    expect(readCollapsed(store)).toBe(true);
    writeCollapsed(store, false);
    expect(readCollapsed(store)).toBe(false);
    const broken = {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("denied");
      },
      removeItem: () => {
        throw new Error("denied");
      },
    };
    expect(readCollapsed(broken)).toBe(false);
    expect(() => writeCollapsed(broken, true)).not.toThrow();
    expect(readCollapsed(null)).toBe(false);
  });
});

describe("automatic collapse on short viewports", () => {
  it("collapses when the preference says so, whatever the height", () => {
    expect(isCollapsed(true, false, false)).toBe(true);
    expect(isCollapsed(true, true, true)).toBe(true);
  });
  it("collapses on a short viewport unless the user opened it for this visit", () => {
    expect(isCollapsed(false, true, false)).toBe(true);
    expect(isCollapsed(false, true, true)).toBe(false);
  });
  it("stays open on a tall viewport", () => {
    expect(isCollapsed(false, false, false)).toBe(false);
  });
  it("opens for a reveal whatever the preference or height", () => {
    expect(isCollapsed(true, false, false, true)).toBe(false);
    expect(isCollapsed(false, true, false, true)).toBe(false);
    expect(isCollapsed(true, true, false, true)).toBe(false);
  });
  it("builds a max-height query, or none when the threshold is 0", () => {
    expect(compactQuery(420)).toBe("(max-height: 419px)");
    expect(compactQuery(0)).toBeNull();
  });
});

describe("gainedSubDaily", () => {
  it("is false on the first look (page load)", () => {
    expect(gainedSubDaily(null, ["a"])).toBe(false);
  });
  it("is true when a sub-daily instance arrives", () => {
    expect(gainedSubDaily([], ["a"])).toBe(true);
    expect(gainedSubDaily(["a"], ["a", "b"])).toBe(true);
  });
  it("is false when one goes or nothing changes", () => {
    expect(gainedSubDaily(["a", "b"], ["a"])).toBe(false);
    expect(gainedSubDaily(["a"], ["a"])).toBe(false);
    expect(gainedSubDaily([], [])).toBe(false);
  });
});
