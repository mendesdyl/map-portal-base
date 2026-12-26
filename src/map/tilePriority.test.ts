import { describe, expect, it } from "vitest";
import { distanceToCentre, isUseful, overlaps, WORLD_WIDTH, type FocusView } from "./tilePriority";

const view = (over: Partial<FocusView> = {}): FocusView => ({
  wanted: { a: true },
  z: 4,
  extent: [0, 0, 100, 100],
  center: [50, 50],
  target: null,
  interacting: false,
  ...over,
});
const tile = (key: string, z: number, x: number, y = 0) => ({
  key,
  z,
  extent: [x, y, x + 50, y + 50] as [number, number, number, number],
});

describe("isUseful", () => {
  it("keeps what the frame wants and drops the rest", () => {
    expect(isUseful(tile("a", 4, 0), view())).toBe(true);
    expect(isUseful(tile("b", 4, 500), view())).toBe(false);
    expect(isUseful(tile("old", 3, 0), view())).toBe(false);
  });

  it("keeps only target-zoom, target-area tiles while animating", () => {
    const v = view({ target: { z: 5, extent: [0, 0, 50, 50] } });
    expect(isUseful(tile("a", 4, 0), v)).toBe(false);
    expect(isUseful(tile("new", 5, 0), v)).toBe(true);
    expect(isUseful(tile("far", 5, 60), v)).toBe(false);
  });

  it("allows a margin around the view while dragging, same zoom only", () => {
    const v = view({ interacting: true });
    expect(isUseful(tile("edge", 4, 110), v)).toBe(true);
    expect(isUseful(tile("far", 4, 130), v)).toBe(false);
    expect(isUseful(tile("zoom", 3, 110), v)).toBe(false);
  });
});

describe("geometry", () => {
  it("does not count tiles that only touch", () => {
    expect(overlaps([100, 0, 150, 50], [0, 0, 100, 100])).toBe(false);
  });

  it("matches world copies", () => {
    expect(overlaps([WORLD_WIDTH + 10, 0, WORLD_WIDTH + 20, 10], [0, 0, 100, 100])).toBe(true);
    expect(distanceToCentre([WORLD_WIDTH - 10, -5, WORLD_WIDTH, 5], [5, 0])).toBeCloseTo(10);
  });
});

describe("a map in degrees", () => {
  it("matches the copies of its own world", () => {
    expect(overlaps([361, 0, 362, 1], [0, 0, 10, 10], 360)).toBe(true);
    expect(overlaps([361, 0, 362, 1], [0, 0, 10, 10])).toBe(false);
    expect(distanceToCentre([179, -1, 180, 1], [-179, 0], 360)).toBeCloseTo(1.5);
    const v = view({ target: { z: 5, extent: [170, 0, 190, 10] }, world: 360 });
    expect(isUseful({ key: "a", z: 5, extent: [-180, 0, -170, 10] }, v)).toBe(true);
  });
});
