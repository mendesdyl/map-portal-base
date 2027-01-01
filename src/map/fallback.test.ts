import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LayerConfig, When } from "../core/types";
import { dayWindow, endDay, minuteWindow } from "../time/window";
import { ChainRun, createFallbackMemory, PRIMARY_RETRY_MS, type Report } from "./fallback";

const fb = (start?: string) => ({ service: "s", product: "p", source: {}, ...(start ? { start } : {}) });
const cfg = (...fallbacks: object[]) => ({ id: "a", source: {}, fallbacks }) as unknown as LayerConfig;
const AT = new Date("2026-06-01T12:00:00Z");
const BUSY = { level: "busy" as const, text: "Loading", uid: "u" };
const NO_DATA = {
  level: "error" as const,
  text: "No data",
  uid: "u",
  noData: { layerId: "a", when: dayWindow("2026-01-01") },
};

function run(
  c = cfg(fb(), fb()),
  opts: {
    visible?: boolean;
    throws?: number[];
    lacks?: (index: number, date: string, at: Date) => boolean;
  } = {},
) {
  const memory = createFallbackMemory();
  const reports: Report[] = [];
  const hooks = {
    draw: vi.fn((index: number, report: Report) => {
      if (opts.throws?.includes(index)) throw new Error("boom");
      reports.push(report);
    }),
    state: vi.fn(),
    switched: vi.fn(),
    exhausted: vi.fn(),
    cleared: vi.fn(),
  };
  const chain = new ChainRun({
    cfg: c,
    memory,
    when: dayWindow("2026-01-01"),
    at: AT,
    visible: opts.visible ?? true,
    policy: { failures: 3, timeoutMs: 1000 },
    lacks: (_cfg, index, when, at) => opts.lacks?.(index, endDay(when), at) ?? false,
    hooks,
  });
  chain.start();
  const now = () => reports.at(-1)!;
  const failThrice = () => {
    const r = now();
    for (let i = 0; i < 3; i++) r.health("fail");
  };
  return { chain, memory, hooks, reports, now, failThrice };
}

describe("ChainRun", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("moves on after enough failures with nothing loaded, and announces once it answers", () => {
    const t = run();
    t.now().health("fail");
    t.now().health("fail");
    expect(t.chain.index).toBe(0);
    t.now().health("fail");
    expect(t.chain.index).toBe(1);
    expect(t.hooks.switched).not.toHaveBeenCalled();
    t.now().health("ok");
    expect(t.hooks.switched).toHaveBeenCalledExactlyOnceWith(1);
    expect(t.chain.status).toBe("ok");
  });

  it("stays when something loaded", () => {
    const t = run();
    t.now().health("ok");
    for (let i = 0; i < 9; i++) t.now().health("fail");
    expect(t.chain.index).toBe(0);
  });

  describe("a picture with gaps, whose refusals arrive first", () => {
    const refusedFirst = (asked: number) => {
      const t = run();
      t.now().status(BUSY);
      for (let i = 0; i < asked; i++) t.now().health("request");
      t.failThrice();
      return t;
    };

    it("stays when a tile that was still on its way has something", () => {
      const t = refusedFirst(6);
      expect(t.chain.index).toBe(0);
      t.now().health("ok");
      for (let i = 0; i < 2; i++) t.now().health("fail");
      vi.advanceTimersByTime(60_000);
      expect(t.chain).toMatchObject({ index: 0, status: "ok" });
    });

    it("moves on as soon as the last tile is refused too", () => {
      const t = refusedFirst(5);
      t.now().health("fail");
      expect(t.chain.index).toBe(0);
      t.now().health("fail");
      expect(t.chain.index).toBe(1);
    });

    it("does not wait long for the others, and not at all once it is gone", () => {
      const t = refusedFirst(6);
      vi.advanceTimersByTime(600);
      t.now().health("fail"); // does not start the wait again
      vi.advanceTimersByTime(400);
      expect(t.chain.index).toBe(1);
      const gone = refusedFirst(6);
      gone.chain.dispose();
      expect(vi.getTimerCount()).toBe(0);
    });
  });

  it("moves on for a no-data message and withholds it until the chain is exhausted", () => {
    const t = run();
    expect(t.now().status(NO_DATA)).toBe(false);
    expect(t.now().status(NO_DATA)).toBe(false);
    expect(t.chain.index).toBe(2);
    expect(t.hooks.exhausted).not.toHaveBeenCalled();
    t.now().status(NO_DATA);
    expect(t.chain).toMatchObject({ index: 0, status: "failed" });
    expect(t.hooks.exhausted).toHaveBeenCalledExactlyOnceWith(NO_DATA, null, null);
    expect(t.hooks.draw).toHaveBeenLastCalledWith(0, expect.anything());
    // The layer's own source can still recover.
    expect(t.now().status(BUSY)).toBe(false);
    t.now().health("ok");
    expect(t.chain.status).toBe("ok");
    expect(t.hooks.cleared).toHaveBeenCalled();
  });

  it("ends in a failure when no service said that there is no data", () => {
    const broken = run(cfg(fb()));
    for (let i = 0; i < 3; i++) broken.now().health("fail", "HTTP 500");
    broken.failThrice(); // a picture does not say why
    expect(broken.hooks.exhausted).toHaveBeenCalledExactlyOnceWith(null, null, "HTTP 500");

    const none = run(cfg(fb()));
    for (let i = 0; i < 3; i++) none.now().health("missing");
    none.failThrice();
    expect(none.hooks.exhausted).toHaveBeenCalledExactlyOnceWith(null, null, null);
  });

  it("says no data only when the layer's own source did, and none of its requests failed", () => {
    const end = (own: (t: ReturnType<typeof run>) => void, backup: (t: ReturnType<typeof run>) => void) => {
      const t = run(cfg(fb()));
      own(t);
      backup(t);
      expect(t.hooks.exhausted).toHaveBeenCalledOnce();
      const [noData, , failure] = t.hooks.exhausted.mock.lastCall!;
      return [noData, failure];
    };
    const tiles =
      (...results: ("fail" | "missing")[]) =>
      (t: ReturnType<typeof run>) => {
        const r = t.now();
        for (const result of results) r.health(result, result === "fail" ? "HTTP 500" : undefined);
      };
    const broken = tiles("fail", "fail", "fail");
    const none = tiles("missing", "missing", "missing");
    const saysNone = (t: ReturnType<typeof run>) => void t.now().status(NO_DATA);

    expect(end(broken, none)).toEqual([null, "HTTP 500"]);
    expect(end(broken, saysNone)).toEqual([null, "HTTP 500"]);
    expect(end(tiles("missing", "fail", "fail"), broken)).toEqual([null, "HTTP 500"]);
    const afterTiles = (t: ReturnType<typeof run>) => {
      t.now().health("fail", "HTTP 500");
      saysNone(t);
    };
    expect(end(afterTiles, none)).toEqual([null, "HTTP 500"]);
    const silent = (t: ReturnType<typeof run>) => {
      t.now().status(BUSY);
      vi.advanceTimersByTime(1000);
    };
    expect(end(silent, none)).toEqual([null, "no answer"]);
    // What the layer's own source says stands, whatever happens to the others.
    expect(end(none, broken)).toEqual([null, null]);
    expect(end(saysNone, broken)).toEqual([NO_DATA, null]);
  });

  it("says no data only for the layer's own source, also when that one cannot be built", () => {
    const t = run(cfg(fb()), { throws: [0] });
    for (let i = 0; i < 3; i++) t.now().health("missing");
    expect(t.hooks.exhausted).toHaveBeenCalledOnce();
    expect(t.hooks.exhausted.mock.lastCall![2]).not.toBeNull();
  });

  it("lets a message with a button through, but not a failure that the next service answers", () => {
    const button = { label: "Add key", run: () => {} };
    const t = run();
    expect(t.now().status({ level: "info", text: "Needs a key", uid: "u", action: button })).toBe(true);
    expect(t.now().status({ level: "error", text: "could not load", uid: "u", action: button })).toBe(false);
    expect(t.chain.index).toBe(1);
  });

  it("skips services that do not cover the date", () => {
    const t = run(cfg(fb("2030-01-01"), fb()));
    t.failThrice();
    expect(t.chain.index).toBe(2);
  });

  it("moves past a service that cannot be built", () => {
    const t = run(cfg(fb(), fb()), { throws: [1] });
    t.failThrice();
    expect(t.chain.index).toBe(2);
  });

  it("moves on after silence, restarting the clock for each new tile", () => {
    const t = run();
    t.now().status(BUSY);
    vi.advanceTimersByTime(800);
    t.now().health("request");
    vi.advanceTimersByTime(800);
    expect(t.chain.index).toBe(0);
    vi.advanceTimersByTime(200);
    expect(t.chain.index).toBe(1);
  });

  it("counts silence from the last answer, so a slow service that draws tile by tile stays", () => {
    const t = run();
    t.now().status(BUSY);
    for (let i = 0; i < 20; i++) t.now().health("request");
    vi.advanceTimersByTime(800);
    t.now().health("fail");
    vi.advanceTimersByTime(800); // 1.6 s after asking, but 0.8 s after the last answer
    for (let i = 0; i < 19; i++) {
      t.now().health("ok");
      vi.advanceTimersByTime(900);
    }
    expect(t.chain).toMatchObject({ index: 0, status: "ok" });
  });

  it("does not time out while nothing is pending, or while hidden", () => {
    const t = run();
    t.now().status(BUSY);
    t.now().idle(); // every tile was cancelled
    vi.advanceTimersByTime(5000);
    expect(t.chain.index).toBe(0);
    t.chain.setVisible(false);
    t.now().status(BUSY);
    vi.advanceTimersByTime(5000);
    expect(t.chain.index).toBe(0);
    t.chain.setVisible(true);
    vi.advanceTimersByTime(1000);
    expect(t.chain.index).toBe(1);
  });

  it("moves on when everything asked for was refused, even below the threshold", () => {
    const t = run();
    t.now().health("fail");
    t.now().idle();
    expect(t.chain.index).toBe(1);
  });

  it("ignores late reports from a replaced handle", () => {
    const t = run();
    const old = t.now();
    t.failThrice();
    old.health("ok");
    old.health("fail");
    expect(old.status(NO_DATA)).toBe(false);
    expect(t.chain).toMatchObject({ index: 1, status: "trying" });
    t.chain.dispose();
    t.now().health("fail");
  });

  it("keeps its position on a style change and starts again on a date change", () => {
    const t = run();
    t.failThrice();
    t.chain.restyle();
    expect(t.chain.index).toBe(1);
    expect(t.chain.changeWhen(dayWindow("2026-01-02"), AT)).toBe(true);
    expect(t.chain.index).toBe(0);
    expect(t.chain.changeWhen(dayWindow("2026-01-03"), AT)).toBe(false);
  });

  it("starts at the service that worked after two bad dates, and retries its own source later", () => {
    const t = run();
    t.failThrice();
    t.now().health("ok");
    t.chain.changeWhen(dayWindow("2026-01-02"), AT);
    t.failThrice();
    t.now().health("ok");
    expect(t.chain.changeWhen(dayWindow("2026-01-03"), AT)).toBe(false);
    expect(t.chain.index).toBe(1);
    expect(t.hooks.switched).toHaveBeenCalledOnce();
    // From there, the layer's own source is still asked before giving up.
    t.now().status(NO_DATA);
    expect(t.chain.index).toBe(2);
    t.now().status(NO_DATA);
    expect(t.chain.index).toBe(0);
    expect(t.hooks.exhausted).not.toHaveBeenCalled();
    t.now().health("ok"); // success at its own source clears the memory
    t.chain.changeWhen(dayWindow("2026-01-04"), AT);
    expect(t.chain.index).toBe(0);
  });

  describe("which service a new date starts with", () => {
    const c = cfg(fb());
    const memory = (now = () => 0) => {
      const m = createFallbackMemory(now);
      return { m, start: (date: string, added = false) => m.startIndex(c, dayWindow(date), AT, added) };
    };

    it("asks the own source for an older date after newer ones were refused", () => {
      const { m, start } = memory();
      for (const d of ["2026-01-09", "2026-01-08", "2026-01-07"])
        m.primaryFailed(c, dayWindow(d), AT, "refused");
      m.worked("a", 1);
      expect(start("2026-01-06")).toBe(0);
    });

    it("skips a refused date, and dates after two refused ones", () => {
      const { m, start } = memory();
      m.primaryFailed(c, dayWindow("2026-01-05"), AT, "refused");
      m.worked("a", 1);
      expect(start("2026-01-05")).toBe(1);
      expect(start("2026-01-06")).toBe(0); // one missing day says little about the next
      m.primaryFailed(c, dayWindow("2026-01-06"), AT, "refused");
      expect(start("2026-01-08")).toBe(1);
    });

    it("skips every date after two were met with silence", () => {
      const { m, start } = memory();
      m.primaryFailed(c, dayWindow("2026-01-05"), AT, "silent");
      m.worked("a", 1);
      expect(start("2026-01-01")).toBe(0);
      m.primaryFailed(c, dayWindow("2026-01-04"), AT, "silent");
      expect(start("2026-01-01")).toBe(1);
    });

    it("asks the own source again after a while, when added again, and once it has answered", () => {
      let now = 0;
      const { m, start } = memory(() => now);
      m.primaryFailed(c, dayWindow("2026-01-01"), AT, "silent");
      m.primaryFailed(c, dayWindow("2026-01-02"), AT, "silent");
      m.worked("a", 1);
      expect(start("2026-01-03")).toBe(1);
      expect(start("2026-01-03", true)).toBe(0);
      now = PRIMARY_RETRY_MS;
      expect(start("2026-01-03")).toBe(0);
      now = 0;
      m.worked("a", 0);
      expect(start("2026-01-03")).toBe(0);
    });
  });

  describe("which service a longer window starts with", () => {
    const takes = (window: object) => ({ time: { step: "PT10M", window } });
    const c = { ...cfg(fb()), source: takes({ day: { min: 1, max: 31 } }) } as unknown as LayerConfig;
    const start = (missed: When[], when: When, of = c) => {
      const m = createFallbackMemory(() => 0);
      for (const w of missed) m.primaryFailed(of, w, AT, "refused");
      m.worked("a", 1);
      return m.startIndex(of, when, AT, false);
    };

    it("asks the own source for a week that reaches back before the days it refused", () => {
      const refused = [dayWindow("2026-01-08"), dayWindow("2026-01-09")];
      expect(start(refused, dayWindow("2026-01-10"))).toBe(1);
      expect(start(refused, dayWindow("2026-01-09", 7))).toBe(0);
      expect(start(refused, dayWindow("2026-01-15", 7))).toBe(0); // it starts on a day that was refused
      expect(start(refused, dayWindow("2026-01-16", 7))).toBe(1);
    });

    it("skips the same length on the same days, and a later one after two", () => {
      const week = dayWindow("2026-01-09", 7);
      expect(start([week], week)).toBe(1);
      expect(start([week], dayWindow("2026-01-10", 7))).toBe(0);
      expect(start([week, dayWindow("2026-01-10", 7)], dayWindow("2026-01-11", 7))).toBe(1);
    });

    it("compares what the own source shows, not what is asked", () => {
      const daily = cfg(fb());
      const noon = minuteWindow("2026-01-09T12:00Z");
      expect(start([noon], dayWindow("2026-01-09", 7), daily)).toBe(1);
      expect(start([noon], minuteWindow("2026-01-09T18:00Z", 1440), daily)).toBe(1);
    });
  });

  it("tells silence from refusal", () => {
    const silent = run();
    silent.now().status(BUSY);
    vi.advanceTimersByTime(1000);
    silent.now().health("ok");
    silent.chain.changeWhen(dayWindow("2025-12-31"), AT);
    expect(silent.chain.index).toBe(0);
    silent.now().status(BUSY);
    vi.advanceTimersByTime(1000);
    silent.now().health("ok");
    silent.chain.changeWhen(dayWindow("2025-12-30"), AT);
    expect(silent.chain.index).toBe(1);

    const refused = run();
    refused.failThrice();
    refused.now().health("ok");
    for (const d of ["2025-12-31", "2025-12-30", "2025-12-29"]) {
      refused.chain.changeWhen(dayWindow(d), AT);
      expect(refused.chain.index).toBe(0);
      refused.failThrice();
      refused.now().health("ok");
    }
  });

  it("never asks a service for a day it is known to miss, which it might answer with another day", () => {
    const { chain, failThrice, now, hooks } = run(cfg(fb(), fb()), {
      lacks: (index, date) => index === 1 && date === "2026-01-01",
    });
    failThrice();
    expect(chain.index).toBe(2);
    now().health("ok");
    chain.changeWhen(dayWindow("2026-01-02"), AT);
    failThrice();
    expect(chain.index).toBe(1);

    const only = run(cfg(fb()), { lacks: () => true });
    only.failThrice();
    expect(only.hooks.exhausted).toHaveBeenCalled();
    expect(only.hooks.draw).toHaveBeenCalledTimes(1);
    expect(hooks.exhausted).not.toHaveBeenCalled();
  });

  it("asks the next service with the clock of the last choice", () => {
    const asked = vi.fn((_index: number, _date: string, _at: Date) => false);
    const { chain, failThrice } = run(cfg(fb(), fb()), { lacks: asked });
    const [later, latest] = [new Date("2026-06-01T18:00:00Z"), new Date("2026-06-02T07:00:00Z")];
    chain.changeWhen(dayWindow("2026-01-02"), later);
    asked.mockClear();
    failThrice();
    expect(asked.mock.calls).toEqual([[1, "2026-01-02", later]]);
    // A choice that changes nothing of what is drawn now.
    chain.follow(dayWindow("2026-01-03"), latest);
    asked.mockClear();
    failThrice();
    expect(asked.mock.calls).toEqual([[2, "2026-01-03", latest]]);
  });
});
