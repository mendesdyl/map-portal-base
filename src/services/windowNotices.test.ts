import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createStore } from "../core/store";
import type { AppState, Config, LayerInstance, When } from "../core/types";
import { dayWindow, minuteWindow } from "../time/window";
import { createActiveSources } from "./activeSources";
import { createStatusBus } from "./status";
import { shownText, watchWindowLengths } from "./windowNotices";

const day = (max: number) => ({ day: { min: 1, max } });
const source = (step: string, window?: object) => ({ source: { type: "x", time: { step, window } } });
const layer = (title: string, own: object, ...backups: object[]) => ({ title, ...own, fallbacks: backups });
const config = {
  layers: new Map<string, unknown>([
    ["ten", layer("Ten", source("P1D", day(10)), source("P1D"), source("P1D", day(31)))],
    ["five", layer("Five", source("P1D", day(5)))],
    ["hours", layer("Hours", source("PT10M", { minute: { min: 10, max: 1440 } }), source("PT10M"))],
    ["daily", layer("Daily", source("P1D"))],
    ["slots", layer("Slots", source("PT10M"))],
    ["still", layer("Still", { source: { type: "x" } })],
    ["months", layer("Months", source("P1M"), source("P1D"))],
    ["backed", layer("Backed by months", source("P1D", day(10)), source("P1M"))],
  ]),
} as unknown as Config;
const on = (id: string, over: Partial<LayerInstance> = {}): LayerInstance => ({
  uid: id,
  id,
  opacity: 1,
  visible: true,
  ...over,
});

beforeEach(() => vi.useFakeTimers({ now: new Date("2026-12-14T18:37:00Z") }));
afterEach(() => vi.useRealTimers());

function setup(when: When, ...layers: LayerInstance[]) {
  const store = createStore({ when, layers } as unknown as AppState);
  const status = createStatusBus();
  const active = createActiveSources();
  const push = vi.spyOn(status, "push");
  const stop = watchWindowLengths(store, config, status, active);
  const set = (over: Partial<AppState>) => store.update((s) => ({ ...s, ...over }));
  return { store, status, active, push, stop, set, said: () => status.list().map((e) => e.text) };
}
const month = dayWindow("2026-12-12", 31);

describe("a length that a layer cannot show", () => {
  it("is said with what the layer shows instead, from the first look on", () => {
    expect(setup(month, on("ten")).said()).toEqual(["Ten shows 10 days, not 31 days."]);
    const last24 = minuteWindow("2026-12-14T18:37Z", 1440);
    expect(setup(last24, on("ten")).said()).toEqual(["Ten shows 2 days, not 24 hours."]);
    expect(setup(month, on("hours")).said()).toEqual(["Hours shows 24 hours to 23:59 UTC, not 31 days."]);
  });

  it("is said of 24 hours that are not the day in the date bar", () => {
    const today = dayWindow("2026-12-14");
    const t = setup(dayWindow("2026-12-13"), on("hours"));
    const badge = () => shownText(config.layers.get("hours")!, on("hours"), t.store.get(), t.active);
    expect([t.said(), badge()]).toEqual([[], null]);
    t.set({ when: today });
    expect(t.said()).toEqual(["Hours shows 24 hours to 18:30 UTC, not 1 day."]);
    expect(badge()).toBe("24 hours to 2026-12-14 18:30 UTC");
    t.status.list()[0]!.action!.run();
    expect(t.store.get().when).toEqual(minuteWindow("2026-12-14T18:37Z", 1440));
    expect([t.said(), badge()]).toEqual([[], null]);
  });

  it("is one message for all layers, so that it pushes no error off the list", () => {
    const t = setup(dayWindow("2026-12-12"));
    for (const n of [1, 2, 3, 4]) t.status.push({ level: "error", text: `failed ${n}` });
    t.set({ when: month, layers: [on("ten"), on("five"), on("hours")] });
    expect(t.said()).toEqual([
      "failed 1",
      "failed 2",
      "failed 3",
      "failed 4",
      "Ten shows 10 days, not 31 days. Five shows 5 days, not 31 days. Hours shows 24 hours to 23:59 UTC, not 31 days.",
    ]);
  });

  it("stays until it is dismissed, and is not said again while nothing about it changes", () => {
    const t = setup(month, on("ten"));
    t.status.clear(t.status.list()[0]!.id);
    t.set({ when: dayWindow("2026-12-01", 31) });
    t.set({ layers: [on("ten", { opacity: 0.5 })] });
    expect(t.said()).toEqual([]);
    t.set({ when: dayWindow("2026-12-01", 21) });
    expect(t.said()).toEqual(["Ten shows 10 days, not 21 days."]);
  });

  it("names the end that is shown now, and does not come back for another end once it is dismissed", () => {
    const t = setup(month, on("hours"));
    t.set({ when: dayWindow("2026-12-10", 31) });
    expect(t.said()).toEqual(["Hours shows 24 hours to 23:59 UTC, not 31 days."]);
    t.status.clear(t.status.list()[0]!.id);
    t.set({ when: dayWindow("2026-12-09", 31) });
    expect(t.said()).toEqual([]);
    t.set({ when: dayWindow("2026-12-09", 21) });
    expect(t.said()).toEqual(["Hours shows 24 hours to 23:59 UTC, not 21 days."]);
  });

  it("names the date too when it is not the last one in the date bar", () => {
    const pinned = on("hours", { when: dayWindow("2026-11-01", 3) });
    const t = setup(dayWindow("2026-12-12"), pinned);
    expect(t.said()).toEqual(["Hours shows 24 hours to 2026-11-01 23:59 UTC, not 3 days."]);
    t.set({ when: dayWindow("2026-11-01") });
    expect(t.said()).toEqual(["Hours shows 24 hours to 23:59 UTC, not 3 days."]);
  });

  it("goes when the length fits, and when the layer is hidden or removed", () => {
    for (const over of [
      { when: dayWindow("2026-12-12", 10) },
      { layers: [on("ten", { visible: false })] },
      { layers: [] },
    ]) {
      const t = setup(month, on("ten"));
      t.set(over);
      expect(t.said()).toEqual([]);
      t.set({ when: month, layers: [on("ten")] });
      expect(t.said()).toHaveLength(1);
    }
  });

  it("is not said of a layer that takes no window: it shows the end, as it always did", () => {
    expect(setup(month, on("daily"), on("slots"), on("still"), on("unknown")).said()).toEqual([]);
  });

  it("follows the service that draws the layer", () => {
    const t = setup(dayWindow("2026-12-12", 7), on("ten"), on("hours"));
    expect(t.said()).toEqual(["Hours shows 24 hours to 23:59 UTC, not 7 days."]);
    t.active.set("ten", { index: 1, status: "trying" });
    t.active.set("hours", { index: 1, status: "trying" });
    expect(t.said()).toEqual([
      "Ten shows 1 day, not 7 days. Hours shows 10 minutes to 00:00 UTC, not 7 days.",
    ]);
    t.active.set("ten", { index: 2, status: "ok" });
    expect(t.said()).toEqual(["Hours shows 10 minutes to 00:00 UTC, not 7 days."]);
  });

  it("is on the card when the layer's own source or the service that draws it cannot show all", () => {
    const badge = (id: string, index: number) => {
      const t = setup(dayWindow("2026-12-12", 7), on(id));
      t.active.set(id, { index, status: "ok" });
      return shownText(config.layers.get(id)!, on(id), t.store.get(), t.active);
    };
    // One picture of a month has the whole week, one of a day has not.
    expect([badge("months", 0), badge("months", 1)]).toEqual([null, "2026-12-12"]);
    // The layer could show the week, but the service that draws it now takes no window.
    expect([badge("backed", 0), badge("backed", 1)]).toEqual([null, "2026-12-12"]);
  });

  it("offers the length that fits, and keeps the day the map has moved to since", () => {
    const t = setup(month, on("ten"));
    t.set({ when: dayWindow("2026-12-02", 31) });
    const { action } = t.status.list()[0]!;
    expect(action!.label).toBe("Use 10 days");
    action!.run();
    expect(t.store.get().when).toEqual(dayWindow("2026-12-02", 10));
    expect(t.said()).toEqual([]);
  });

  it("offers a pinned layer its own length, and leaves the map's alone", () => {
    const t = setup(dayWindow("2026-12-12"), on("ten", { when: dayWindow("2026-11-01", 31) }));
    expect(t.said()).toEqual(["Ten shows 10 days, not 31 days."]);
    t.status.list()[0]!.action!.run();
    expect(t.store.get()).toMatchObject({
      when: dayWindow("2026-12-12"),
      layers: [{ when: dayWindow("2026-11-01", 10) }],
    });
    expect(t.said()).toEqual([]);
  });

  it("is no longer looked for once the portal is gone", () => {
    const t = setup(dayWindow("2026-12-12"), on("ten"));
    t.stop();
    t.set({ when: month });
    t.active.set("ten", { index: 1, status: "ok" });
    expect(t.push).not.toHaveBeenCalled();
  });
});
