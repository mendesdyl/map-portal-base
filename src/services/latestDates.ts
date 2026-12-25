// Latest available date per layer, from public/snapshots/latest.json (no DOM). Everything here
// degrades to "no information" when the snapshot is missing or a layer has no entry.
import { setDate } from "../core/actions";
import { isSubDaily, latestSlot, parseStep, snapDateTime, snapToStep, subDailyLayers } from "../core/steps";
import type { Store } from "../core/store";
import type { AppState, Config, IsoDate, IsoTime } from "../core/types";
import type { ActiveSources } from "./activeSources";
import type { CoverageIndex } from "./coverage";
import type { StatusBus } from "./status";
import type { LatestSnapshot, SnapshotClient } from "./snapshots";

export interface LatestEntry {
  latest: IsoDate;
  latestTime?: IsoTime;
  /** First date with data, when the snapshot has it (older snapshots don't). */
  start?: IsoDate;
  startTime?: IsoTime;
}

export interface LatestDates {
  latestFor(layerId: string): LatestEntry | undefined;
}

const isDay = (v: unknown): v is IsoDate => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
const isClock = (v: unknown): v is IsoTime => typeof v === "string" && /^\d{2}:\d{2}$/.test(v);

export const noLatestDates: Readonly<LatestDates> = { latestFor: () => undefined };

export function createLatestDates(snapshot: LatestSnapshot | null): LatestDates {
  const layers = snapshot?.layers ?? {};
  return {
    latestFor: (id) => {
      const e = Object.hasOwn(layers, id) ? layers[id] : undefined;
      if (!e || !isDay(e.latest)) return undefined;
      // `start` is optional and checked on its own: a malformed one is dropped, never the whole entry.
      const out: LatestEntry = { latest: e.latest };
      if (isClock(e.latestTime)) out.latestTime = e.latestTime;
      if (isDay(e.start)) {
        out.start = e.start;
        if (isClock(e.startTime)) out.startTime = e.startTime;
      }
      return out;
    },
  };
}

/** Loads latest.json once (the client caches it). A missing or broken snapshot gives an empty lookup. */
export async function loadLatestDates(client: Pick<SnapshotClient, "latest">): Promise<LatestDates> {
  try {
    return createLatestDates(await client.latest());
  } catch {
    return noLatestDates;
  }
}

const MONTHS: readonly string[] = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

/** "2026-12-11" → "11 Dec 2026". */
export function formatDay(d: IsoDate): string {
  const [y, m, day] = d.split("-");
  return `${Number(day)} ${MONTHS[Number(m) - 1] ?? m} ${y}`;
}

/** "12 Dec 2026", or "12 Dec 2026 23:50 UTC" when a time is given. */
export function noDataWhen(date: IsoDate, time?: string | null): string {
  return time ? `${formatDay(date)} ${time} UTC` : formatDay(date);
}

/** True when the layer's time step is shorter than a day. */
export function layerIsSubDaily(config: Config, id: string): boolean {
  const src = config.layers.get(id)?.source;
  const t = src && "time" in src ? src.time : undefined;
  const step = t ? parseStep(t.step) : null;
  return Boolean(step && isSubDaily(step));
}

/** "11 Dec 2026", plus "23:50 UTC" for sub-daily layers. */
export function formatLatest(e: LatestEntry): string {
  return e.latestTime ? `${formatDay(e.latest)} ${e.latestTime} UTC` : formatDay(e.latest);
}

/**
 * The newest slot of a sub-daily layer: the snapshot's `latest` + `latestTime` when it has one, else
 * now minus the layer's lag (config `time.lagMinutes`), snapped down to the layer's step. Never later
 * than `now`.
 */
export function latestSlotFor(
  config: Config,
  latest: LatestDates,
  id: string,
  now: Date = new Date(),
): { date: IsoDate; time: IsoTime } | null {
  const src = config.layers.get(id)?.source;
  const t = src && "time" in src ? src.time : undefined;
  const step = t ? parseStep(t.step) : null;
  if (!t || !step || !isSubDaily(step)) return null;
  const e = latest.latestFor(id);
  const fallback = latestSlot(step, t.lagMinutes ?? 0, now);
  if (!e?.latestTime) return fallback;
  const c = snapDateTime(e.latest, snapToStep(e.latestTime, step), step, now);
  return { date: c.date, time: c.time ?? "00:00" };
}

/** The time of day to show on `date` for the sub-daily layers in `state`: newest slot on today, else null. */
export function defaultTimeOn(
  state: AppState,
  config: Config,
  latest: LatestDates,
  date: IsoDate,
  now: Date = new Date(),
): IsoTime | null {
  const first = subDailyLayers(state, config)[0];
  if (!first) return null;
  const slot = latestSlotFor(config, latest, first.inst.id, now);
  if (!slot || slot.date !== date) return null;
  // The state's grid may be finer than the layer's own (a 10-minute layer beside an hourly one).
  return slot.time;
}

/**
 * First load: with no date in the URL, start at the first active layer's newest data. For a sub-daily
 * layer that is its latest slot (date and time, from the snapshot or now minus lag); for a daily one,
 * its latest date when older than the default date. A date in the URL wins, but a URL date of today
 * without a time still starts at the newest slot when a sub-daily layer is active.
 */
export function applyLatestDate(
  state: AppState,
  latest: LatestDates,
  urlHasDate: boolean,
  config?: Config,
  now: Date = new Date(),
): AppState {
  let s = state;
  const first = s.layers[0];
  if (!urlHasDate && first && !first.date) {
    const slot = config ? latestSlotFor(config, latest, first.id, now) : null;
    const e = latest.latestFor(first.id);
    if (slot) s = setDate(s, slot.date, slot.time, now);
    else if (e && e.latest < s.date) s = setDate(s, e.latest, e.latestTime ?? null, now);
  }
  if (config && s.time === null) {
    const time = defaultTimeOn(s, config, latest, s.date, now);
    if (time) s = setDate(s, s.date, time, now);
  }
  return s;
}

/**
 * When a sub-daily layer is turned on and no time is set yet, start at its newest slot if the selected
 * date has one (today), so a geostationary layer opens on current imagery instead of 00:00. Never overrides a time.
 */
export function watchSubDailyTime(store: Store<AppState>, config: Config, latest: LatestDates): () => void {
  return store.subscribe((next, prev) => {
    if (next.time !== null || next.layers === prev.layers) return;
    const time = defaultTimeOn(next, config, latest, next.date);
    if (time) store.update((s) => (s.time === null ? setDate(s, s.date, time) : s));
  });
}

const noticeKey = (uid: string) => `latest:${uid}`;

/**
 * When the user turns on a layer that no service covers on the selected date, raise the "no data for this
 * date" notice (the UI offers the jump to a day with data). Never moves the date by itself. The message
 * follows the selected date while it stays uncovered, and clears when the layer is removed, the date is
 * covered, or a service draws it after all (a snapshot can be a few hours behind).
 */
export function watchCoverageNotices(
  store: Store<AppState>,
  config: Config,
  coverage: CoverageIndex,
  status: Pick<StatusBus, "push" | "clearFor">,
  active?: Pick<ActiveSources, "get" | "subscribe">,
): () => void {
  const open = new Set<string>(); // layer uids with a notice up
  const covered = (id: string, date: IsoDate) => {
    const cfg = config.layers.get(id);
    return !cfg || coverage.of(cfg, date).covered;
  };
  const close = (uid: string) => {
    if (open.delete(uid)) status.clearFor(noticeKey(uid));
  };
  const announce = (inst: AppState["layers"][number], date: IsoDate, selectedTime: IsoTime | null) => {
    const time = layerIsSubDaily(config, inst.id) ? selectedTime : null;
    open.add(inst.uid);
    status.push({
      level: "info",
      uid: noticeKey(inst.uid),
      text: `${config.layers.get(inst.id)?.title ?? inst.id} has no data for ${noDataWhen(date, time)}.`,
      noData: { layerId: inst.id, layerUid: inst.uid, date, time },
    });
  };
  const offActive = active?.subscribe((uid) => {
    if (active.get(uid).status === "ok") close(uid);
  });
  const offStore = store.subscribe((next, prev) => {
    if (next.layers === prev.layers && next.date === prev.date) return;
    for (const uid of [...open]) {
      const inst = next.layers.find((l) => l.uid === uid);
      if (!inst || covered(inst.id, next.date)) close(uid);
      else if (next.date !== prev.date || next.time !== prev.time) announce(inst, next.date, next.time);
    }
    if (next.layers === prev.layers) return;
    const before = new Set(prev.layers.map((l) => l.uid));
    for (const inst of next.layers) {
      if (before.has(inst.uid) || inst.date || covered(inst.id, next.date)) continue;
      announce(inst, next.date, next.time);
    }
  });
  return () => {
    offStore();
    offActive?.();
  };
}
