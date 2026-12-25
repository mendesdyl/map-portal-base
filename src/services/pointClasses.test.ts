import { describe, expect, it } from "vitest";
import type { PointClasses } from "../core/types";
import { classFor, classRange, colorFor } from "./pointClasses";

const classes: PointClasses = {
  field: "depth",
  missing: { label: "No data", color: "grey" },
  breaks: [
    { label: "Very low", min: 0, max: 0.5, color: "c0" },
    { label: "Low", min: 0.5, max: 1.1, color: "c1" },
    { label: "Medium", min: 1.1, max: 1.6, color: "c2" },
    { label: "High", min: 1.6, max: 3, color: "c3" },
    { label: "Very high", min: 3, color: "c4" },
  ],
};

describe("classFor", () => {
  it("uses inclusive upper bounds", () => {
    expect(classFor(0, classes)?.label).toBe("Very low");
    expect(classFor(0.5, classes)?.label).toBe("Very low");
    expect(classFor(0.51, classes)?.label).toBe("Low");
    expect(classFor(1.6, classes)?.label).toBe("Medium");
    expect(classFor(3, classes)?.label).toBe("High");
    expect(classFor(9.9, classes)?.label).toBe("Very high");
  });
  it("gives no class to a missing value; colorFor falls back to `missing`", () => {
    expect(classFor(null, classes)).toBeNull();
    expect(classFor(Number.NaN, classes)).toBeNull();
    expect(colorFor(null, classes)).toBe("grey");
    expect(colorFor(2, classes)).toBe("c3");
    expect(colorFor(undefined, { ...classes, missing: undefined })).toBeNull();
  });
  it("describes ranges", () => {
    expect(classRange(classes.breaks[0]!, "m")).toBe("up to 0.5 m");
    expect(classRange(classes.breaks[1]!, "m")).toBe("0.5 to 1.1 m");
    expect(classRange(classes.breaks[4]!, "m")).toBe("over 3 m");
  });
});
