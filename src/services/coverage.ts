// Which dates each layer has data for, over all its services: core/coverage.ts fed with the snapshots.
// Without snapshots it falls back to what config says, and assumes data where nothing is known.
import {
  inGap,
  layerCoverage,
  type LayerCoverage,
  type SourceDates,
  type SourceDown,
} from "../core/coverage";
import type { IsoDate, LayerConfig } from "../core/types";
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
  of(cfg: LayerConfig, date: IsoDate): LayerCoverage;
  /** The service at `index` of the layer's chain is known to miss this day. */
  lacks(cfg: LayerConfig, index: number, date: IsoDate): boolean;
}

const STATES: readonly string[] = ["removed", "empty", "error"];

export function createCoverage(latest: LatestDates, snap: CoverageSnapshot | null): CoverageIndex {
  const downOf = (id: string) => {
    const d = snap?.down && Object.hasOwn(snap.down, id) ? snap.down[id] : undefined;
    return d && STATES.includes(d.state) ? d : null;
  };
  const of = (cfg: LayerConfig, date: IsoDate) =>
    layerCoverage(cfg, { own: latest.latestFor(cfg.id), down: downOf(cfg.id), sources: snap?.sources }, date);
  return { of, lacks: (cfg, index, date) => inGap(of(cfg, date), index, date) };
}

export async function loadCoverage(
  client: Pick<SnapshotClient, "json">,
  latest: LatestDates | Promise<LatestDates>,
): Promise<CoverageIndex> {
  const snap = await client.json<CoverageSnapshot>("coverage.json").catch(() => null);
  return createCoverage(await latest, snap);
}
