import { describe, expect, it } from "vitest";
import { hourOptions, limitFor, minuteOptions, nearestAvailable, stepAvailable, unionSlots } from "./slots";
import { slotsOfDay, type Step } from "./steps";

const TEN: Step = { months: 0, days: 0, minutes: 10 };
const HOUR: Step = { months: 0, days: 0, minutes: 60 };
const grid10 = slotsOfDay(TEN);
const grid1 = slotsOfDay(HOUR);
const NOW = new Date("2026-12-14T12:34:00Z");

describe("unionSlots", () => {
  it("is null when every layer is unknown", () => {
    expect(unionSlots([null, null], TEN)).toBeNull();
    expect(unionSlots([], TEN)).toBeNull();
  });
  it("merges two layers, sorted and unique", () => {
    expect(
      unionSlots(
        [
          ["01:00", "03:00"],
          ["02:00", "03:00"],
        ],
        HOUR,
      ),
    ).toEqual(["01:00", "02:00", "03:00"]);
  });
  it("ignores an unknown layer beside a known one", () => {
    expect(unionSlots([null, ["05:00"]], HOUR)).toEqual(["05:00"]);
  });
  it("snaps hourly slots onto a 10-minute grid and keeps an empty day empty", () => {
    expect(unionSlots([["05:00"], ["05:10", "05:20"]], TEN)).toEqual(["05:00", "05:10", "05:20"]);
    expect(unionSlots([["05:07"]], TEN)).toEqual(["05:00"]);
    expect(unionSlots([[]], TEN)).toEqual([]);
  });
});

describe("hourOptions", () => {
  it("offers all hours enabled when unknown", () => {
    const o = hourOptions(grid1, null);
    expect(o).toHaveLength(24);
    expect(o.every((x) => !x.disabled && !x.noData)).toBe(true);
  });
  it("disables hours without a file and flags them as no data", () => {
    const o = hourOptions(grid10, ["03:00", "03:10", "07:50"]);
    expect(o.filter((x) => !x.disabled).map((x) => x.value)).toEqual(["03", "07"]);
    expect(o.find((x) => x.value === "04")).toMatchObject({ disabled: true, noData: true });
  });
  it("disables later hours past the limit without calling them no data", () => {
    const o = hourOptions(grid1, null, "12:34");
    expect(o.find((x) => x.value === "12")).toMatchObject({ disabled: false });
    expect(o.find((x) => x.value === "13")).toMatchObject({ disabled: true, noData: false });
  });
});

describe("minuteOptions", () => {
  it("disables minutes of the hour with no file", () => {
    const o = minuteOptions(grid10, ["03:00", "03:30", "04:10"], "03");
    expect(o.map((x) => [x.value, x.disabled])).toEqual([
      ["00", false],
      ["10", true],
      ["20", true],
      ["30", false],
      ["40", true],
      ["50", true],
    ]);
    expect(o[1]!.noData).toBe(true);
  });
  it("applies the limit", () => {
    const o = minuteOptions(grid10, null, "12", "12:34");
    expect(o.filter((x) => !x.disabled).map((x) => x.value)).toEqual(["00", "10", "20", "30"]);
  });
});

describe("nearestAvailable", () => {
  const day = ["02:00", "05:00", "09:00"];
  it("keeps a time that exists or when unknown", () => {
    expect(nearestAvailable(day, "05:00")).toBe("05:00");
    expect(nearestAvailable(null, "06:00")).toBe("06:00");
  });
  it("prefers the nearest earlier slot, else the first later one", () => {
    expect(nearestAvailable(day, "06:00")).toBe("05:00");
    expect(nearestAvailable(day, "01:00")).toBe("02:00");
    expect(nearestAvailable(day, "23:50")).toBe("09:00");
  });
  it("never goes past the limit", () => {
    expect(nearestAvailable(day, "10:00", "04:00")).toBe("02:00");
    expect(nearestAvailable(["13:00"], "12:00", "12:34")).toBeNull();
  });
  it("is null for an empty day", () => {
    expect(nearestAvailable([], "05:00")).toBeNull();
  });
});

describe("limitFor", () => {
  it("is now's time only on today", () => {
    expect(limitFor("2026-12-14", NOW)).toBe("12:34");
    expect(limitFor("2026-12-13", NOW)).toBe("99:99");
  });
});

describe("stepAvailable", () => {
  const days: Record<string, string[] | null> = {
    "2026-12-10": ["22:00", "23:00"],
    "2026-12-11": [],
    "2026-12-12": ["01:00", "02:00"],
    "2026-12-13": null,
    "2026-12-14": ["00:00", "11:00", "13:00"],
  };
  const on = (d: string) => (d in days ? days[d]! : null);
  it("steps within a day over gaps", () => {
    expect(stepAvailable("2026-12-12T01:00Z", 1, on, grid1, NOW)).toBe("2026-12-12T02:00Z");
    expect(stepAvailable("2026-12-14T00:00Z", 1, on, grid1, NOW)).toBe("2026-12-14T11:00Z");
  });
  it("crosses midnight and skips an empty day", () => {
    expect(stepAvailable("2026-12-10T23:00Z", 1, on, grid1, NOW)).toBe("2026-12-12T01:00Z");
    expect(stepAvailable("2026-12-12T01:00Z", -1, on, grid1, NOW)).toBe("2026-12-10T23:00Z");
  });
  it("falls back to the grid on an unknown day", () => {
    expect(stepAvailable("2026-12-12T02:00Z", 1, on, grid1, NOW)).toBe("2026-12-13T00:00Z");
    expect(stepAvailable("2026-12-13T10:00Z", 1, on, grid1, NOW)).toBe("2026-12-13T11:00Z");
    expect(stepAvailable("2026-12-14T00:00Z", -1, on, grid1, NOW)).toBe("2026-12-13T23:00Z");
  });
  it("never passes now", () => {
    expect(stepAvailable("2026-12-14T11:00Z", 1, on, grid1, NOW)).toBeNull();
  });
  it("is null when nothing lies that way", () => {
    expect(stepAvailable("2026-12-10T22:00Z", -1, () => [], grid1, NOW)).toBeNull();
  });
});
