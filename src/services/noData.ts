// The "this layer has no data for this date" notice: which status messages become notices, and where
// the "jump to the last day of data" button goes. Pure (no DOM), so it is unit-tested in Node.
import { lastCoveredDay } from "../core/coverage";
import { instantAt } from "../core/dates";
import type { AppState, Config, IsoDate, IsoInstant, LayerConfig, When } from "../core/types";
import { endDay, whenText } from "../time/window";
import type { ActiveSources } from "./activeSources";
import type { CoverageIndex } from "./coverage";
import { formatDay, formatLatest, type LatestDates } from "./latestDates";
import type { StatusEntry } from "./status";

export interface JumpTarget {
  /** Where the window should end. Its length stays. */
  end: IsoDate | IsoInstant;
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
  /** Null when the last day is unknown, already the selected one, or the layer is pinned. */
  jump: JumpTarget | null;
  /** The layer, when no service has any data for it: the notice then leads to its description. */
  explain: LayerConfig | null;
}

/**
 * Where to jump from a window without data: the last day a working service has, before it when there is one. `at` is the
 * clock that the window was worked out with.
 */
export function jumpFrom(
  cfg: LayerConfig,
  coverage: CoverageIndex,
  latest: LatestDates,
  when: When,
  at: Date,
): JumpTarget | null {
  const c = coverage.of(cfg, when, at);
  const day = lastCoveredDay(c, endDay(c.when));
  if (!day) return null;
  // The layer's own newest day has a time of day when it is sub-daily.
  const own = latest.latestFor(cfg.id);
  return own?.latest === day && own.latestTime && c.when.unit === "minute"
    ? { end: instantAt(day, own.latestTime), label: formatLatest(own) }
    : { end: day, label: formatDay(day) };
}

/** The notices for the status entries that carry `noData`, newest last, one per layer instance. */
export function noDataNotices(
  entries: readonly StatusEntry[],
  state: AppState,
  config: Config,
  latest: LatestDates,
  coverage: CoverageIndex,
  active: Pick<ActiveSources, "clock">,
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
    const at = active.clock(key);
    const none = cfg ? coverage.of(cfg, nd.when, at).none : false;
    let jump = cfg && !inst.when ? jumpFrom(cfg, coverage, latest, nd.when, at) : null;
    if (jump && (jump.end === nd.when.end || jump.end === endDay(nd.when))) jump = null;
    out.push({
      key,
      statusId: e.id,
      title,
      text: none
        ? `${title} has no data at the moment: no service can show it.`
        : `${title} has no data for ${whenText(nd.when, formatDay)}.`,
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

/**
 * Bottom offset (px from the viewport's bottom edge) that puts the notices' lower edge at the date bar's
 * top edge; null when the bar isn't on screen (full map), so CSS falls back to the source line.
 */
export function anchorOffset(viewportH: number, bar: { top: number; height: number } | null): number | null {
  if (!bar || bar.height <= 0) return null;
  return Math.max(0, Math.round(viewportH - bar.top));
}
