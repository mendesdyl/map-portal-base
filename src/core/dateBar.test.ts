import { describe, expect, it } from "vitest";
import {
  COLLAPSED_KEY,
  isCollapsed,
  gainedSubDaily,
  initialToOpen,
  pillLabel,
  pillText,
  readCollapsed,
  toHiddenWithValue,
  toToggleLabel,
  writeCollapsed,
} from "./dateBar";

describe("date bar To control", () => {
  it("opens on load only with a range end", () => {
    expect(initialToOpen(null)).toBe(false);
    expect(initialToOpen("2026-12-10")).toBe(true);
  });
  it("names the toggle with the hidden value", () => {
    expect(toToggleLabel(false, null)).toBe("Show To date");
    expect(toToggleLabel(false, "2026-12-10")).toBe("Show To date (2026-12-10)");
    expect(toToggleLabel(true, "2026-12-10")).toBe("Hide To date");
  });
  it("flags a hidden value", () => {
    expect(toHiddenWithValue(false, "2026-12-10")).toBe(true);
    expect(toHiddenWithValue(true, "2026-12-10")).toBe(false);
    expect(toHiddenWithValue(false, null)).toBe(false);
  });
});

describe("collapsed pill", () => {
  it("shows the time only for sub-daily layers", () => {
    expect(pillText("2026-12-13", "12:10", false)).toBe("2026-12-13");
    expect(pillText("2026-12-13", null, true)).toBe("2026-12-13");
    expect(pillText("2026-12-13", "12:10", true)).toBe("2026-12-13 12:10");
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
