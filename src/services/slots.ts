// Which sub-daily time slots have a file on a given day (hourly and 10-minute layers), from the
// snapshot file slots.json. The date bar uses it to offer only times that exist.
// Unknown (day outside the snapshot's window, snapshot missing or not loaded yet) is `null`:
// callers then allow every slot on the layer's grid, as before.
import { todayUtc } from "../core/dates";
import { parseStep } from "../core/steps";
import type { IsoDate, IsoTime } from "../core/types";
import type { SlotsSnapshot, SnapshotClient } from "./snapshots";

export interface SlotIndex {
  /** Times ("HH:MM", UTC) with a file for this layer on this day, sorted; null when not known. */
  slotsFor(layerId: string, date: IsoDate): IsoTime[] | null;
  /** Start loading the index if it is not loaded yet (call when a sub-daily layer is active). */
  ensure(): void;
  /** Called when the index finishes loading; returns an unsubscribe. */
  subscribe(fn: () => void): () => void;
}

/** Knows nothing: every slot on the grid stays selectable. */
export const noSlots: Readonly<SlotIndex> = {
  slotsFor: () => null,
  ensure: () => {},
  subscribe: () => () => {},
};

const MINUTE = 60_000;
/** Never invent slots further back than this, however old slots.json is. */
const MAX_EXTENSION_MINUTES = 360;

/**
 * Today's slots for the date bar: the recorded ones plus grid slots the snapshot could not know about yet.
 * The file was written some time ago, and a slot appears on the server `lagMinutes` after its time, so slots in
 * (max(last recorded, generated - lag), now - lag] may exist by now but are not in the file: without this,
 * new data would stay hidden until the file is written again. Slots between the last recorded one and
 * `generated - lag` are left out on purpose: they were due when the snapshot looked and had no file (gaps).
 * A layer with no slot anywhere in the snapshot's window (ended or idle) gets nothing added.
 */
export function extendToday(o: {
  date: IsoDate;
  recorded: IsoTime[];
  /** True when the layer has at least one slot in any day of the snapshot. */
  hasAny: boolean;
  generated: Date;
  now: Date;
  stepMinutes: number;
  lagMinutes: number;
}): IsoTime[] {
  if (!o.hasAny || o.stepMinutes <= 0) return o.recorded;
  const dayStart = Date.parse(`${o.date}T00:00:00Z`);
  const dayEnd = dayStart + 24 * 60 * MINUTE;
  const lag = o.lagMinutes * MINUTE;
  const last = o.recorded.at(-1);
  const lastMs = last ? Date.parse(`${o.date}T${last}:00Z`) : -Infinity;
  const to = o.now.getTime() - lag;
  const from = Math.max(lastMs, o.generated.getTime() - lag, to - MAX_EXTENSION_MINUTES * MINUTE);
  const step = o.stepMinutes * MINUTE;
  const added: IsoTime[] = [];
  for (let t = dayStart; t < dayEnd && t <= to; t += step) {
    if (t > from) added.push(new Date(t).toISOString().slice(11, 16) as IsoTime);
  }
  return added.length ? [...o.recorded, ...added] : o.recorded;
}

interface LayerSlots {
  stepMinutes: number;
  days: Map<IsoDate, IsoTime[]>;
  hasAny: boolean;
}

function decode(snap: SlotsSnapshot): Map<string, LayerSlots> {
  const out = new Map<string, LayerSlots>();
  for (const [id, entry] of Object.entries(snap.layers ?? {})) {
    const step = parseStep(entry.step);
    const days = new Map<IsoDate, IsoTime[]>();
    let hasAny = false;
    for (const [date, packed] of Object.entries(entry.days ?? {})) {
      if (typeof packed !== "string") continue; // not known
      const times = packed
        .split(",")
        .filter((t) => /^\d{4}$/.test(t))
        .map((t) => `${t.slice(0, 2)}:${t.slice(2)}` as IsoTime)
        .sort();
      // Only "" is a day without a file; a day of which no time can be read is not known.
      if (packed !== "" && !times.length) continue;
      if (times.length) hasAny = true;
      days.set(date as IsoDate, times);
    }
    out.set(id, { stepMinutes: step ? step.minutes : 0, days, hasAny });
  }
  return out;
}

/**
 * Loads slots.json on the first `ensure()` (nothing is requested at page load), decodes it once and answers
 * from memory. Anything unknown (not loaded yet, load failed, layer or day not in the file) is `null`.
 * Subscribers are called once, when the file has loaded; a failed load never notifies.
 */
export function createSlotIndex(
  client: Pick<SnapshotClient, "slots">,
  opts: { lagMinutes?: (layerId: string) => number; now?: () => Date } = {},
): SlotIndex {
  const now = opts.now ?? (() => new Date());
  let started = false;
  let data: Map<string, LayerSlots> | null = null;
  let generated = new Date(0);
  const subs = new Set<() => void>();
  return {
    slotsFor(layerId, date) {
      const layer = data?.get(layerId);
      const recorded = layer?.days.get(date);
      if (!layer || !recorded) return null;
      if (date !== todayUtc(now())) return [...recorded];
      return extendToday({
        date,
        recorded,
        hasAny: layer.hasAny,
        generated,
        now: now(),
        stepMinutes: layer.stepMinutes,
        lagMinutes: opts.lagMinutes?.(layerId) ?? 0,
      });
    },
    ensure() {
      if (started) return;
      started = true;
      void client
        .slots()
        .then((snap) => {
          if (!snap || typeof snap !== "object" || !snap.layers) return;
          data = decode(snap);
          const g = Date.parse(snap.generated);
          generated = new Date(Number.isNaN(g) ? 0 : g);
          for (const fn of [...subs]) fn();
        })
        .catch(() => {});
    },
    subscribe(fn) {
      subs.add(fn);
      return () => subs.delete(fn);
    },
  };
}
