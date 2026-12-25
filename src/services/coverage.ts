// Which dates each layer has data for, over all its services: core/coverage.ts fed with the snapshots.
// Without snapshots it falls back to what config says, and assumes data where nothing is known.
import { layerCoverage, type LayerCoverage, type SourceDates, type SourceDown } from "../core/coverage";
import type { LayerConfig, When } from "../core/types";
import type { LatestDates } from "./latestDates";
import type { SnapshotClient } from "./snapshots";

/** public/snapshots/coverage.json */
export interface CoverageSnapshot {
  generated: string;
  /** Layer id → why its own source has nothing to show. Layers that work, or were not checked, are absent. */
  down: Record<string, SourceDown>;
  /** sourceKey() → first and last day of that service's data set. */
  sources: Record<string, SourceDates>;
}

export interface CoverageIndex {
  /** `at` is the clock that what the layer shows was worked out with: `ActiveSources.clock`. */
  of(cfg: LayerConfig, when: When, at: Date): LayerCoverage;
  /** The service at `index` of the layer's chain is known to miss everything it would show of this window. */
  lacks(cfg: LayerConfig, index: number, when: When, at: Date): boolean;
}

const STATES: readonly string[] = ["removed", "empty", "error"];

/** A day, or a bare month or year. */
const isDate = (v: unknown): v is string => typeof v === "string" && /^\d{4}(-\d\d(-\d\d)?)?$/.test(v);
const isGap = (v: unknown): v is string =>
  typeof v === "string" && /^\d{4}-\d\d-\d\d(\/\d{4}-\d\d-\d\d)?$/.test(v);

/** The dates of each service that can be read. The others are not known, so the service may have any day. */
function readSources(sources: unknown): Record<string, SourceDates> {
  const out: Record<string, SourceDates> = {};
  for (const [key, dates] of Object.entries(Object(sources) as Record<string, Partial<SourceDates> | null>)) {
    const { start, end, gaps } = dates ?? {};
    if (!isDate(start) || !isDate(end)) continue;
    out[key] = { start, end, ...(Array.isArray(gaps) ? { gaps: gaps.filter(isGap) } : {}) };
  }
  return out;
}

export function createCoverage(latest: LatestDates, snap: CoverageSnapshot | null): CoverageIndex {
  const downOf = (id: string) => {
    const d = snap?.down && Object.hasOwn(snap.down, id) ? snap.down[id] : undefined;
    return d && STATES.includes(d.state) ? d : null;
  };
  const sources = readSources(snap?.sources);
  const of = (cfg: LayerConfig, when: When, at: Date) =>
    layerCoverage(cfg, { own: latest.latestFor(cfg.id), down: downOf(cfg.id), sources }, when, at);
  return { of, lacks: (cfg, index, when, at) => of(cfg, when, at).spans[index]?.lacks ?? false };
}

export async function loadCoverage(
  client: Pick<SnapshotClient, "json">,
  latest: LatestDates | Promise<LatestDates>,
): Promise<CoverageIndex> {
  const snap = await client.json<CoverageSnapshot>("coverage.json").catch(() => null);
  return createCoverage(await latest, snap);
}
