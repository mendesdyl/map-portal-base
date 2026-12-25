// Latest available date per layer, from public/snapshots/latest.json (no DOM). Everything here
// degrades to "no information" when the snapshot is missing or a layer has no entry.
import { setWhen } from "../core/actions";
import { dayOf, instantAt, latestDate, todayUtc, toInstant } from "../core/dates";
import {
  isSubDaily,
  latestSlot,
  parseStep,
  slotAt,
  slotLayers,
  subDailyLayers,
  timeTemplate,
  windowAt,
} from "../core/steps";
import type { Store } from "../core/store";
import type { AppState, Config, IsoDate, IsoInstant, IsoTime, LayerInstance, When } from "../core/types";
import { endDay, moveEnd, sameWhen, whenText } from "../time/window";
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
): IsoInstant | null {
  const time = timeTemplate(config.layers.get(id)?.source);
  const step = time ? parseStep(time.step) : null;
  if (!time || !step || !isSubDaily(step)) return null;
  const e = latest.latestFor(id);
  return e?.latestTime
    ? slotAt(instantAt(e.latest, e.latestTime), step, now)
    : latestSlot(step, time.lagMinutes ?? 0, now);
}

/**
 * The newest moment for the layers that follow the portal's window with hours and minutes: the newest slot of the
 * first one that shows slots, and `now` when they all take a window. Null when there are none.
 */
export function newestMoment(
  state: AppState,
  config: Config,
  latest: LatestDates,
  now: Date = new Date(),
): IsoInstant | null {
  const slots = slotLayers(state, config)[0];
  if (slots) return latestSlotFor(config, latest, slots.inst.id, now);
  return subDailyLayers(state, config).length ? toInstant(now) : null;
}

/** Whether a layer that follows the portal's window has nothing to show for a day as a whole. */
const needsMinutes = (state: AppState, config: Config): boolean =>
  subDailyLayers(state, config).some((l) => !l.window?.day);

/**
 * The window to show in place of a single day, when a layer cannot show days: up to the newest moment, if that is on
 * this day. Null when the window should stay, as one of several days or on an older day does.
 */
function newestOn(state: AppState, config: Config, latest: LatestDates, now = new Date()): When | null {
  const { when } = state;
  if (when.unit !== "day" || when.days > 1) return null;
  if (!needsMinutes(state, config)) return null;
  const at = newestMoment(state, config, latest, now);
  // West of Greenwich the latest day on offer can be the one before the current UTC day.
  const sameDay =
    at && (dayOf(at) === when.end || (dayOf(at) === todayUtc(now) && when.end === latestDate(now)));
  return sameDay ? windowAt(state, config, at, now) : null;
}

/**
 * What "Today" gives: the window moved to the newest end that its layers have. One day stays a day while every layer
 * can show it as such, and several days stay days unless a layer shows a slot: then the newest time is what is asked.
 */
export function newestWindow(
  state: AppState,
  config: Config,
  latest: LatestDates,
  now: Date = new Date(),
): When {
  const { when } = state;
  const timed =
    when.unit === "minute" ||
    slotLayers(state, config).length > 0 ||
    (when.days === 1 && needsMinutes(state, config));
  const at = timed ? newestMoment(state, config, latest, now) : null;
  return windowAt(state, config, at ?? latestDate(now), now);
}

/**
 * First load: with no date in the URL, start at the first active layer's newest data. For a layer that shows hours
 * and minutes that is its latest slot (from the snapshot or now minus lag); for a daily one,
 * its latest date when older than the default date. A date in the URL wins, but a URL date of today
 * without a time still starts at the newest slot when a sub-daily layer is active.
 */
export function applyLatestDate(
  state: AppState,
  latest: LatestDates,
  urlHasDate: boolean,
  config: Config,
  now: Date = new Date(),
): AppState {
  let s = state;
  const first = s.layers[0];
  if (!urlHasDate && first && !first.when) {
    const only = { ...s, layers: [first] };
    const at = needsMinutes(only, config) ? newestMoment(only, config, latest, now) : null;
    const e = latest.latestFor(first.id);
    if (at) s = setWhen(s, windowAt(only, config, at, now), now);
    else if (e && e.latest < endDay(s.when)) s = setWhen(s, moveEnd(s.when, e.latest, now), now);
  }
  const newest = newestOn(s, config, latest, now);
  return newest ? setWhen(s, newest, now) : s;
}

/**
 * When a layer that shows hours and minutes is turned on and the window is a single day, start at its newest slot if
 * that is on the day (today), so a geostationary layer opens on current imagery instead of 00:00. Never overrides a
 * time, nor a window of several days.
 */
export function watchSubDailyTime(store: Store<AppState>, config: Config, latest: LatestDates): () => void {
  return store.subscribe((next, prev) => {
    if (next.layers === prev.layers) return;
    const when = newestOn(next, config, latest);
    if (when) store.update((s) => (sameWhen(s.when, next.when) ? setWhen(s, when) : s));
  });
}

const noticeKey = (uid: string) => `latest:${uid}`;

/**
 * When the user turns on a layer that no service covers in the selected window, raise the "no data for this
 * date" notice (the UI offers the jump to a day with data). Never moves the window by itself. The message
 * follows the window while it stays uncovered, and clears when the layer is removed, the window is
 * covered, or a service draws it after all (a snapshot can be a few hours behind). Start it after the map, which
 * works out first what each layer shows.
 */
export function watchCoverageNotices(
  store: Store<AppState>,
  config: Config,
  coverage: CoverageIndex,
  status: Pick<StatusBus, "push" | "clearFor">,
  active: Pick<ActiveSources, "get" | "clock" | "subscribe">,
): () => void {
  /** By layer uid: the notices that are up, and what they are about. */
  const open = new Map<string, When>();
  /** What the layer would show, when nothing has data for it; else null. */
  const missing = ({ id, uid }: LayerInstance, when: When): When | null => {
    const cfg = config.layers.get(id);
    const c = cfg && coverage.of(cfg, when, active.clock(uid));
    return c && !c.covered ? c.when : null;
  };
  const close = (uid: string) => {
    if (open.delete(uid)) status.clearFor(noticeKey(uid));
  };
  const announce = ({ uid, id }: LayerInstance, when: When) => {
    open.set(uid, when);
    status.push({
      level: "info",
      uid: noticeKey(uid),
      text: `${config.layers.get(id)?.title ?? id} has no data for ${whenText(when, formatDay)}.`,
      noData: { layerId: id, layerUid: uid, when },
    });
  };
  const offActive = active.subscribe((uid) => {
    if (active.get(uid).status === "ok") close(uid);
  });
  const offStore = store.subscribe((next, prev) => {
    if (next.layers === prev.layers && sameWhen(next.when, prev.when)) return;
    for (const [uid, about] of [...open]) {
      const inst = next.layers.find((l) => l.uid === uid);
      const when = inst ? missing(inst, next.when) : null;
      if (!inst || !when) close(uid);
      else if (!sameWhen(when, about)) announce(inst, when);
    }
    if (next.layers === prev.layers) return;
    const before = new Set(prev.layers.map((l) => l.uid));
    for (const inst of next.layers) {
      const when = before.has(inst.uid) || inst.when ? null : missing(inst, next.when);
      if (when) announce(inst, when);
    }
  });
  return () => {
    offStore();
    offActive();
  };
}
