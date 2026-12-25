import { describe, expect, it } from "vitest";
import { formatValue, valueDate } from "./pointValue";
import type { LayerInstance } from "../core/types";

const inst = (over: Partial<LayerInstance> = {}): LayerInstance => ({
  uid: "u",
  id: "a",
  opacity: 1,
  visible: true,
  ...over,
});

describe("point values", () => {
  it("formats values compactly", () => {
    expect(formatValue(294.7123)).toBe("294.7");
    expect(formatValue(0)).toBe("0");
    expect(formatValue(0.012345)).toBe("0.01235");
    expect(formatValue(123456)).toBe("1.23e+5");
  });
  it("a study layer's pinned date wins over the app date", () => {
    const state = { date: "2026-12-10" };
    expect(valueDate(inst(), state)).toBe("2026-12-10");
    expect(valueDate(inst({ date: "2026-11-01" }), state)).toBe("2026-11-01");
  });
});
