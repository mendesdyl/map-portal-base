// The "this layer has no data for this date" notice: which status messages become notices, and where
// the "jump to the last day of data" button goes. Pure (no DOM), so it is unit-tested in Node.
import { lastCoveredDay } from "../core/coverage";
import type { AppState, Config, IsoDate, IsoTime, LayerConfig } from "../core/types";
import type { CoverageIndex } from "./coverage";
import { formatDay, formatLatest, noDataWhen, type LatestDates } from "./latestDates";
import type { StatusEntry } from "./status";

export interface JumpTarget {
  date: IsoDate;
  time: IsoTime | null;
  /** "12 Dec 2026" (plus "23:50 UTC" for a sub-daily layer). */
  label: string;
}

export interface NoDataNotice {
  /** The layer instance's uid: one notice per instance, and the key the UI keeps its element by. */
  key: string;
  /** Id of the status entry, for dismissing. */
  statusId: number;
  title: string;
  text: string;
  /** Null when the last day is unknown, already the selected date, or the layer is date-pinned. */
  jump: JumpTarget | null;
  /** The layer, when no service has any data for it: the notice then leads to its description. */
  explain: LayerConfig | null;
}

/** Where to jump from `date`: the last day a working service has, before it when there is one. */
export function jumpFrom(
  cfg: LayerConfig,
  coverage: CoverageIndex,
  latest: LatestDates,
  date: IsoDate,
): JumpTarget | null {
  const day = lastCoveredDay(coverage.of(cfg, date), date);
  if (!day) return null;
  // The layer's own newest day has a time of day when it is sub-daily.
  const own = latest.latestFor(cfg.id);
  return own?.latest === day
    ? { date: day, time: own.latestTime ?? null, label: formatLatest(own) }
    : { date: day, time: null, label: formatDay(day) };
}

/** The notices for the status entries that carry `noData`, newest last, one per layer instance. */
export function noDataNotices(
  entries: readonly StatusEntry[],
  state: AppState,
  config: Config,
  latest: LatestDates,
  coverage: CoverageIndex,
): NoDataNotice[] {
  const byLayer = new Map<string, StatusEntry>();
  for (const e of entries) {
    if (!e.noData) continue;
    const key = e.noData.layerUid ?? e.uid ?? `status:${e.id}`;
    byLayer.delete(key); // a later entry for the same layer replaces the earlier one, and moves last
    byLayer.set(key, e);
  }
  const out: NoDataNotice[] = [];
  for (const [key, e] of byLayer) {
    const nd = e.noData;
    if (!nd) continue;
    const inst = state.layers.find((l) => l.uid === key);
    // A message for a layer that has since been removed is stale.
    if (!inst) continue;
    const cfg = config.layers.get(nd.layerId);
    const title = cfg?.title ?? nd.layerId;
    const none = cfg ? coverage.of(cfg, nd.date).none : false;
    let jump = cfg && !inst.date ? jumpFrom(cfg, coverage, latest, nd.date) : null;
    if (jump && jump.date === nd.date && (jump.time ?? null) === (nd.time ?? null)) jump = null;
    out.push({
      key,
      statusId: e.id,
      title,
      text: none
        ? `${title} has no data at the moment: no service can show it.`
        : `${title} has no data for ${noDataWhen(nd.date, nd.time)}.`,
      jump,
      explain: none && cfg ? cfg : null,
    });
  }
  return out;
}

/** Accessible name of the jump button: contains the visible "Jump to …" text. */
export function jumpName(n: NoDataNotice): string {
  return n.jump ? `Jump to ${n.jump.label}, the last day with data for ${n.title}` : "";
}
