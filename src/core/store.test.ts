import { describe, expect, it, vi } from "vitest";
import { createStore } from "./store";

describe("createStore", () => {
  it("notifies with next and previous state", () => {
    const s = createStore({ n: 1 });
    const fn = vi.fn();
    s.subscribe(fn);
    s.update((x) => ({ n: x.n + 1 }));
    expect(fn).toHaveBeenCalledWith({ n: 2 }, { n: 1 });
    expect(s.get()).toEqual({ n: 2 });
  });

  it("skips notification when the state object is unchanged", () => {
    const s = createStore({ n: 1 });
    const fn = vi.fn();
    s.subscribe(fn);
    s.update((x) => x);
    expect(fn).not.toHaveBeenCalled();
  });

  it("tells everybody about a change that a listener makes after the one it answers", () => {
    const s = createStore({ layer: "", time: "" });
    s.subscribe((next) => s.update((x) => (next.layer && !x.time ? { ...x, time: "11:30" } : x)));
    const heard = vi.fn();
    s.subscribe(heard);
    s.update((x) => ({ ...x, layer: "slots" }));
    const [first, second] = [
      { layer: "slots", time: "" },
      { layer: "slots", time: "11:30" },
    ];
    expect(heard.mock.calls).toEqual([
      [first, { layer: "", time: "" }],
      [second, first],
    ]);
  });

  it("goes on telling after a listener broke", () => {
    const s = createStore({ n: 1 });
    const off = s.subscribe(() => {
      throw new Error("broken");
    });
    expect(() => s.update(() => ({ n: 2 }))).toThrow("broken");
    off();
    const heard = vi.fn();
    s.subscribe(heard);
    s.update(() => ({ n: 3 }));
    expect(heard.mock.calls).toEqual([[{ n: 3 }, { n: 2 }]]);
  });

  it("unsubscribes", () => {
    const s = createStore({ n: 1 });
    const fn = vi.fn();
    const off = s.subscribe(fn);
    off();
    s.update(() => ({ n: 3 }));
    expect(fn).not.toHaveBeenCalled();
  });
});
