import { describe, expect, it } from "vitest";
import { makeRoom, type Part, type Room } from "./room";

/** A column of `height` px: what each part takes, and what a part takes once it is squeezed. */
function column(
  height: number,
  parts: Partial<Record<Part | "error", number>>,
  squeezed: Partial<Record<Part, [level: number, px: number]>> = {},
) {
  const need = ({ aside, squeeze }: Room) =>
    Object.entries(parts).reduce((sum, [name, px]) => {
      if (aside.has(name as Part)) return sum;
      const [level, less] = squeezed[name as Part] ?? [9, px];
      return sum + (squeeze >= level ? Math.min(px, less) : px);
    }, 0);
  return (room: Room) => need(room) <= height;
}
const none = new Set<Part>();
const names = (r: Room) => [...r.aside].sort();

describe("makeRoom", () => {
  it("leaves everything where it is when it fits", () => {
    expect(makeRoom(column(300, { coords: 30, pill: 50 }), none)).toEqual({ aside: none, squeeze: 0 });
  });
  it("puts the least important aside first, and no more than it takes", () => {
    const fits = column(200, { coords: 30, offer: 40, tools: 50, notices: 60, pill: 50, error: 20 });
    expect(names(makeRoom(fits, none))).toEqual(["coords", "offer"]);
  });
  it("puts them aside in this order, one after the other, as the portal gets lower", () => {
    const px = {
      coords: 10,
      offer: 10,
      brief: 10,
      zoom: 10,
      notices: 10,
      tools: 10,
      legend: 10,
      nodata: 10,
      pill: 10,
    };
    const went: string[] = [];
    for (let height = 80; height >= 0; height -= 10)
      went.push(...names(makeRoom(column(height, px), none)).filter((p) => !went.includes(p)));
    expect(went).toEqual([
      "coords",
      "offer",
      "brief",
      "zoom",
      "notices",
      "tools",
      "legend",
      "nodata",
      "pill",
    ]);
  });
  it("brings back what went for nothing", () => {
    // Without the coordinates it is still too much, and without the zoom buttons there is room for them.
    const fits = column(200, { coords: 10, zoom: 40, pill: 50, error: 130 });
    expect(names(makeRoom(fits, none))).toEqual(["zoom"]);
  });
  it("squeezes notices before anything that can be used goes, but after the coordinates", () => {
    const fits = column(200, { tools: 50, notices: 90, pill: 50, error: 60 }, { notices: [1, 40] });
    expect(makeRoom(fits, none)).toEqual({ aside: new Set(["coords", "offer", "brief"]), squeeze: 1 });
  });
  it("lets the zoom buttons go before a notice that has shrunk", () => {
    const fits = column(200, { zoom: 40, notices: 90, pill: 50, error: 90 }, { notices: [1, 40] });
    expect(makeRoom(fits, none)).toEqual({
      aside: new Set(["coords", "offer", "brief", "zoom"]),
      squeeze: 1,
    });
  });
  it("keeps what the user opened over all the rest, squeezed only when nothing else is left", () => {
    const parts = { tools: 50, notices: 60, pill: 50, legend: 150 };
    const fits = column(200, parts, { legend: [2, 90] });
    expect(names(makeRoom(fits, new Set<Part>(["legend"])))).toEqual(
      expect.arrayContaining(["notices", "tools"]),
    );
    expect(makeRoom(fits, new Set<Part>(["legend"])).aside.has("pill")).toBe(false);
    const withError = column(200, { ...parts, error: 100 }, { legend: [2, 90] });
    const room = makeRoom(withError, new Set<Part>(["legend"]));
    expect(names(room)).toEqual(expect.arrayContaining(["notices", "pill", "tools"]));
    expect(room.aside.has("legend")).toBe(false);
    expect(room.squeeze).toBe(2);
  });
  it("lets opened notices go before the icons, which hold their button", () => {
    const fits = column(200, { rail: 50, notices: 80, error: 140 }, { notices: [2, 44] });
    expect(makeRoom(fits, new Set<Part>(["notices"])).aside.has("rail")).toBe(false);
  });
  it("lets even that go for a failure, and says when the failure itself has to scroll", () => {
    const parts = { rail: 50, legend: 150, error: 120 };
    const opened = new Set<Part>(["legend"]);
    expect(names(makeRoom(column(200, parts, { legend: [2, 90] }), opened))).toContain("legend");
    expect(makeRoom(column(100, parts), opened).squeeze).toBe(3);
  });
});
