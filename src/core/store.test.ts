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

  it("tells the others everything, also what was still to come, and then throws what a listener threw", () => {
    const s = createStore({ n: 1 });
    s.subscribe(() => {
      throw new Error("broken");
    });
    s.subscribe((next) => s.update((x) => (next.n === 2 ? { n: 3 } : x)));
    const heard = vi.fn();
    s.subscribe(heard);
    const broke = vi.fn();
    try {
      s.update(() => ({ n: 2 }));
    } catch (e) {
      broke(e, heard.mock.calls.length);
    }
    expect(heard.mock.calls).toEqual([
      [{ n: 2 }, { n: 1 }],
      [{ n: 3 }, { n: 2 }],
    ]);
    // Once for each change, together, and only when everybody had heard of both.
    const both = expect.objectContaining({ errors: [new Error("broken"), new Error("broken")] });
    expect(broke.mock.calls).toEqual([[both, 2]]);
  });

  it("throws the error itself when there is one, and names all of them when there are more", () => {
    const s = createStore({ n: 1 });
    const own = new TypeError("no such layer");
    s.subscribe(() => {
      throw own;
    });
    const thrown = () => {
      try {
        s.update((x) => ({ n: x.n + 1 }));
      } catch (e) {
        return e;
      }
      return "nothing";
    };
    expect(thrown()).toBe(own);
    s.subscribe(() => {
      throw new Error("no such panel");
    });
    expect(thrown()).toMatchObject({
      message: expect.stringMatching(/no such layer.*no such panel/),
      errors: [own, new Error("no such panel")],
    });
  });

  it("gives the errors to who asked for them, and then throws none", () => {
    const broke = vi.fn();
    const s = createStore({ n: 1 }, broke);
    const own = new Error("no such layer");
    const off = s.subscribe(() => {
      throw own;
    });
    s.update(() => ({ n: 2 }));
    expect(broke.mock.calls).toEqual([[own]]);
    off();
    s.subscribe((next) => s.update(() => ({ n: next.n + 1 })));
    s.update(() => ({ n: 3 }));
    expect(broke.mock.lastCall).toEqual([
      expect.objectContaining({ message: expect.stringContaining("keep changing") }),
    ]);
    expect(() =>
      s.update(() => {
        throw own;
      }),
    ).toThrow(own); // a mistake in the update itself is its caller's
  });

  it("ends with an error when two listeners keep correcting each other, and works again after it", () => {
    const s = createStore({ n: 0 });
    let calls = 0;
    const wants = (n: number) => () => {
      if (++calls > 50_000) throw new Error("this never ends");
      s.update((x) => (x.n === n ? x : { n }));
    };
    const offs = [s.subscribe(wants(1)), s.subscribe(wants(2))];
    expect(() => s.update(() => ({ n: 3 }))).toThrow(/keep changing/);
    expect(calls).toBeLessThan(5000);
    for (const off of offs) off();
    const last = s.get();
    const heard = vi.fn();
    s.subscribe(heard);
    s.update(() => ({ n: 9 }));
    expect(heard.mock.calls, "nothing of the quarrel is left over").toEqual([[{ n: 9 }, last]]);
  });

  it("lets a long row of answers come to its end", () => {
    const s = createStore({ n: 0 });
    s.subscribe(({ n }) => s.update((x) => (n < 50 ? { n: n + 1 } : x)));
    const heard = vi.fn();
    s.subscribe(heard);
    s.update(() => ({ n: 1 }));
    expect(heard).toHaveBeenCalledTimes(50);
    expect(s.get()).toEqual({ n: 50 });
  });

  it("lets one listener make many changes for one", () => {
    const s = createStore({ n: 0, done: 0 });
    s.subscribe((next, prev) => {
      if (next.n !== prev.n) for (let i = 0; i < 500; i++) s.update((x) => ({ ...x, done: x.done + 1 }));
    });
    expect(() => s.update((x) => ({ ...x, n: 1 }))).not.toThrow();
    expect(s.get().done).toBe(500);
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
