import { describe, expect, it, vi } from "vitest";
import { createSlotIndex, extendToday, noSlots } from "./slots";
import type { IsoTime } from "../core/types";
import type { SlotsSnapshot } from "./snapshots";

const snap: SlotsSnapshot = {
  generated: "2026-12-15T09:00:00Z",
  days: 2,
  layers: {
    ten: {
      step: "PT10M",
      days: { "2026-12-14": "0000,0010,2350", "2026-12-15": "0000,0010,0030,0610,0640" },
    },
    hourly: { step: "PT1H", days: { "2026-12-14": "", "2026-12-15": "" } },
  },
};
const at = (iso: string) => () => new Date(iso);
const mkClient = (s: SlotsSnapshot | null | Error = snap) => ({
  slots: vi.fn(async () => {
    if (s instanceof Error) throw s;
    return s;
  }),
});
const settle = () => new Promise((r) => setTimeout(r, 0));

describe("extendToday", () => {
  const base = {
    date: "2026-12-15",
    recorded: ["05:50", "06:10"] as IsoTime[],
    hasAny: true,
    generated: new Date("2026-12-15T09:00:00Z"),
    stepMinutes: 10,
    lagMinutes: 90,
  };
  it("adds grid slots after generated-lag up to now-lag", () => {
    // generated - lag = 07:30, now - lag = 08:00 → 07:40, 07:50, 08:00
    const r = extendToday({ ...base, now: new Date("2026-12-15T09:30:00Z") });
    expect(r).toEqual(["05:50", "06:10", "07:40", "07:50", "08:00"]);
  });
  it("starts after the last recorded slot when that is newer than generated-lag", () => {
    const r = extendToday({ ...base, recorded: ["08:00"], now: new Date("2026-12-15T09:50:00Z") });
    expect(r).toEqual(["08:00", "08:10", "08:20"]);
  });
  it("leaves the day alone when nothing is due, or the layer has no data at all", () => {
    expect(extendToday({ ...base, now: new Date("2026-12-15T09:00:00Z") })).toEqual(base.recorded);
    expect(extendToday({ ...base, hasAny: false, now: new Date("2026-12-15T12:00:00Z") })).toEqual(
      base.recorded,
    );
  });
  it("never reaches back more than six hours or past the end of the day", () => {
    const old = { ...base, generated: new Date("2026-12-14T00:00:00Z"), recorded: [] as IsoTime[] };
    const r = extendToday({ ...old, now: new Date("2026-12-15T12:00:00Z") });
    expect(r[0]).toBe("04:40");
    expect(r.at(-1)).toBe("10:30");
    const late = extendToday({ ...old, now: new Date("2026-12-16T05:00:00Z") });
    expect(late.at(-1)).toBe("23:50");
  });
});

describe("createSlotIndex", () => {
  it("a day that cannot be read is not known, and the other days are", async () => {
    const days = { "2026-12-12": 7, "2026-12-13": "midnight", "2026-12-14": "", "2026-12-15": "0000,late" };
    const odd = { ...snap, layers: { ten: { step: "PT10M", days } } } as unknown as SlotsSnapshot;
    const index = createSlotIndex(mkClient(odd), { now: at("2026-12-20T00:00:00Z") });
    index.ensure();
    await settle();
    const dates = ["2026-12-12", "2026-12-13", "2026-12-14", "2026-12-15"] as const;
    expect(dates.map((date) => index.slotsFor("ten", date))).toEqual([null, null, [], ["00:00"]]);
  });
  it("requests nothing until ensure(), then once", async () => {
    const client = mkClient();
    const idx = createSlotIndex(client, { now: at("2026-12-15T09:00:00Z") });
    expect(client.slots).not.toHaveBeenCalled();
    expect(idx.slotsFor("ten", "2026-12-14")).toBeNull();
    idx.ensure();
    idx.ensure();
    expect(client.slots).toHaveBeenCalledTimes(1);
  });

  it("decodes sorted HH:MM for past days; empty days are []", async () => {
    const idx = createSlotIndex(mkClient(), { now: at("2026-12-15T09:00:00Z") });
    idx.ensure();
    await settle();
    expect(idx.slotsFor("ten", "2026-12-14")).toEqual(["00:00", "00:10", "23:50"]);
    expect(idx.slotsFor("hourly", "2026-12-14")).toEqual([]);
  });

  it("is null for a day outside the window, an unknown layer, or before loading", async () => {
    const idx = createSlotIndex(mkClient(), { now: at("2026-12-15T09:00:00Z") });
    expect(idx.slotsFor("ten", "2026-12-14")).toBeNull();
    idx.ensure();
    await settle();
    expect(idx.slotsFor("ten", "2026-12-01")).toBeNull();
    expect(idx.slotsFor("ten", "2026-12-16")).toBeNull();
    expect(idx.slotsFor("nope", "2026-12-14")).toBeNull();
  });

  it("extends today with slots newer than the snapshot, not other days", async () => {
    const idx = createSlotIndex(mkClient(), {
      now: at("2026-12-15T10:00:00Z"),
      lagMinutes: () => 60,
    });
    idx.ensure();
    await settle();
    // generated 09:00 - 60 = 08:00 → 08:10 … now - 60 = 09:00
    expect(idx.slotsFor("ten", "2026-12-15")).toEqual([
      "00:00",
      "00:10",
      "00:30",
      "06:10",
      "06:40",
      "08:10",
      "08:20",
      "08:30",
      "08:40",
      "08:50",
      "09:00",
    ]);
    expect(idx.slotsFor("ten", "2026-12-14")).toEqual(["00:00", "00:10", "23:50"]);
    // The hourly layer has no slot anywhere: nothing is invented.
    expect(idx.slotsFor("hourly", "2026-12-15")).toEqual([]);
  });

  it("notifies subscribers once when loaded, and not after unsubscribe", async () => {
    const idx = createSlotIndex(mkClient(), { now: at("2026-12-15T09:00:00Z") });
    const a = vi.fn();
    const b = vi.fn();
    idx.subscribe(a);
    idx.subscribe(b)();
    idx.ensure();
    await settle();
    expect(a).toHaveBeenCalledTimes(1);
    expect(b).not.toHaveBeenCalled();
  });

  it("answers null and does not throw when the snapshot is missing or the request fails", async () => {
    for (const s of [null, new Error("offline")]) {
      const idx = createSlotIndex(mkClient(s), { now: at("2026-12-15T09:00:00Z") });
      const fn = vi.fn();
      idx.subscribe(fn);
      idx.ensure();
      await settle();
      expect(idx.slotsFor("ten", "2026-12-14")).toBeNull();
      expect(fn).not.toHaveBeenCalled();
    }
  });
});

describe("noSlots", () => {
  it("stays unknown", () => expect(noSlots.slotsFor("x", "2026-12-15")).toBeNull());
});
