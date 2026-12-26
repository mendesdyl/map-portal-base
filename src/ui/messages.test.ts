import { describe, expect, it } from "vitest";
import type { StatusEntry } from "../services/status";
import { arrange, outOfView, type Line } from "./messages";

const entry = (id: number, kind: "error" | "asks" | "brief"): StatusEntry => ({
  id,
  at: 0,
  text: String(id),
  level: kind === "error" ? "error" : "info",
  ...(kind === "asks" ? { action: { label: "Do it", run: () => undefined } } : {}),
});
const [loading, asks, failed, failed2, later] = [
  entry(1, "brief"),
  entry(2, "asks"),
  entry(3, "error"),
  entry(4, "error"),
  entry(5, "asks"),
];
const lines = (...all: StatusEntry[]): Line[] => all.map((e) => ({ e, gone: false }));
/** "2 (1)" is message 2 and the empty place of message 1. */
const seen = (all: Line[]) => all.map((l) => (l.gone ? `(${l.e.id})` : `${l.e.id}`)).join(" ");
const room = { crowded: false, up: false };
const crowded = { crowded: true, up: false };

describe("arrange", () => {
  it("keeps the order in which they came where there is room", () => {
    expect(seen(arrange([loading, asks, failed], room, null))).toBe("1 2 3");
  });
  it("puts failures first where they scroll, then what asks something", () => {
    expect(seen(arrange([loading, asks, failed, failed2], crowded, null))).toBe("3 4 2 1");
  });
  it("adds beside the one that somebody is on, and keeps the place of what goes", () => {
    const hold = { id: 2, lines: lines(loading, asks) };
    expect(seen(arrange([asks, failed], room, hold))).toBe("(1) 2 3");
    expect(seen(arrange([asks, failed], { ...room, up: true }, hold))).toBe("3 (1) 2");
  });
  it("puts a failure next to it where they scroll, and nothing else changes places", () => {
    const hold = { id: 2, lines: lines(loading, asks, failed) };
    expect(seen(arrange([loading, asks, failed, failed2, later], crowded, hold))).toBe("1 2 4 3 5");
    expect(seen(arrange([loading, asks, failed, failed2, later], { ...crowded, up: true }, hold))).toBe(
      "5 1 4 2 3",
    );
  });
});

describe("outOfView", () => {
  // Four messages of 50 px, one under the other.
  const all = [1, 2, 3, 4].map((id) => ({ id, top: id * 50, bottom: id * 50 + 50 }));
  const from = (top: number, height: number) => {
    const { hidden, next } = outOfView(all, { top, bottom: top + height });
    return [hidden.map((m) => m.id), next?.id ?? null];
  };
  it("counts those of which less than half is seen, and leads to the one after what is seen", () => {
    expect(from(50, 200)).toEqual([[], null]);
    expect(from(50, 60)).toEqual([[2, 3, 4], 2]);
    expect(from(50, 80)).toEqual([[3, 4], 3]);
    expect(from(100, 50)).toEqual([[1, 3, 4], 3]);
  });
  it("starts again after the last one", () => {
    expect(from(200, 50)).toEqual([[1, 2, 3], 1]);
  });
});
