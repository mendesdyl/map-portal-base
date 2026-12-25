import { describe, expect, it } from "vitest";
import { formatValue } from "./pointValue";

describe("point values", () => {
  it("formats values compactly", () => {
    expect(formatValue(294.7123)).toBe("294.7");
    expect(formatValue(0)).toBe("0");
    expect(formatValue(0.012345)).toBe("0.01235");
    expect(formatValue(123456)).toBe("1.23e+5");
  });
});
