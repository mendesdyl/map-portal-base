import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LayerConfig } from "../core/types";
import { dayWindow, minuteWindow } from "../time/window";
import { createActiveSources } from "./activeSources";

describe("active sources", () => {
  it("starts at the layer's own source and tells listeners about real changes only", () => {
    const a = createActiveSources();
    const fn = vi.fn();
    const off = a.subscribe(fn);
    expect(a.get("u1")).toEqual({ index: 0, status: "trying" });
    a.set("u1", { index: 1, status: "ok" });
    a.set("u1", { index: 1, status: "ok" });
    expect(fn.mock.calls).toEqual([["u1"]]);
    a.remove("u1");
    a.remove("u1");
    expect(fn).toHaveBeenCalledTimes(2);
    expect(a.get("u1").index).toBe(0);
    off();
    a.set("u1", { index: 2, status: "failed" });
    expect(fn).toHaveBeenCalledTimes(2);
  });
});

describe("what the map shows of a layer", () => {
  beforeEach(() => vi.useFakeTimers({ now: new Date("2026-12-14T12:34:00Z") }));
  afterEach(() => vi.useRealTimers());
  const source = (window: object) => ({ type: "x", time: { step: "PT10M", window } });
  const hours = source({ minute: { min: 10, max: 1440 } });
  const cfg = {
    source: hours,
    fallbacks: [{ source: source({ day: { min: 1, max: 5 } }) }],
  } as unknown as LayerConfig;
  const state = { when: dayWindow("2026-12-14", 7) };
  const last24 = minuteWindow("2026-12-14T12:30Z", 1440);

  it("is what it drew, with the clock of then, until it draws again or takes the layer away", () => {
    const a = createActiveSources();
    const at = new Date();
    a.drew("u", { when: last24, at });
    vi.setSystemTime(new Date("2026-12-15T00:10:00Z"));
    expect(a.shown(cfg, { uid: "u" }, state)).toBe(last24);
    expect(a.clock("u")).toBe(at);
    const next = minuteWindow("2026-12-15T00:10Z", 1440);
    a.drew("u", { when: next, at: new Date() });
    expect(a.shown(cfg, { uid: "u" }, state)).toBe(next);
    a.remove("u");
    vi.setSystemTime(new Date("2026-12-16T12:00:00Z")); // the 14th is over wherever this runs
    expect(a.shown(cfg, { uid: "u" }, state)).toEqual(minuteWindow("2026-12-14T23:59Z", 1440));
  });

  it("is worked out for a layer that it did not draw: its pin or the portal's window, by its service", () => {
    const a = createActiveSources();
    expect(a.shown(cfg, { uid: "u" }, state)).toEqual(last24);
    const pin = minuteWindow("2026-11-01T06:00Z", 60);
    expect(a.shown(cfg, { uid: "u", when: pin }, state)).toBe(pin);
    a.set("u", { index: 1, status: "trying" });
    expect(a.shown(cfg, { uid: "u" }, state)).toEqual(dayWindow("2026-12-14", 5));
    expect([a.clock("u"), a.clock()]).toEqual([new Date(), new Date()]);
  });

  it("tells listeners when it shows another window, not when only the clock moved", () => {
    const a = createActiveSources();
    const fn = vi.fn();
    a.subscribe(fn);
    a.drew("u", { when: last24, at: new Date() });
    a.drew("u", { when: { ...last24 }, at: new Date("2026-12-14T12:35:00Z") });
    expect(fn).toHaveBeenCalledTimes(1);
    a.drew("u", { when: dayWindow("2026-12-14"), at: new Date() });
    expect(fn).toHaveBeenCalledTimes(2);
    a.remove("u");
    expect(fn).toHaveBeenCalledTimes(3);
  });
});
