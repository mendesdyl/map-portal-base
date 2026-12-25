import { describe, expect, it } from "vitest";
import {
  altMoveTarget,
  displayOrder,
  drawIndexOf,
  listMaxHeightCss,
  resolveOpen,
} from "./activeSectionLogic";

describe("active section logic", () => {
  it("lists top of the map first and keeps each draw index", () => {
    expect(displayOrder(["a", "b", "c"])).toEqual([
      { item: "c", drawIndex: 2 },
      { item: "b", drawIndex: 1 },
      { item: "a", drawIndex: 0 },
    ]);
  });
  it("maps a display index to a draw index and back", () => {
    for (let n = 1; n < 5; n++) for (let d = 0; d < n; d++) expect(drawIndexOf(n, drawIndexOf(n, d))).toBe(d);
    expect(drawIndexOf(3, 0)).toBe(2);
  });
  it("moves with Alt+Up towards the top of the map, clamped", () => {
    expect(altMoveTarget(3, 0, "ArrowUp")).toBe(1);
    expect(altMoveTarget(3, 2, "ArrowUp")).toBe(2);
    expect(altMoveTarget(3, 2, "ArrowDown")).toBe(1);
    expect(altMoveTarget(3, 0, "ArrowDown")).toBe(0);
    expect(altMoveTarget(3, 1, "Enter")).toBeNull();
  });
  it("remembers the open state over the default", () => {
    expect(resolveOpen(null, true)).toBe(true);
    expect(resolveOpen("0", true)).toBe(false);
    expect(resolveOpen("1", false)).toBe(true);
    expect(resolveOpen("junk", false)).toBe(false);
  });
  it("derives the list height from the drawer cap", () => {
    expect(listMaxHeightCss(0.5)).toBe("calc(var(--mp-panel-max-h, 60cqh) * 0.5)");
  });
});
