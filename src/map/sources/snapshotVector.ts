// "snapshot-vector": a vector file shipped with the site in public/snapshots/, because its origin
// sends no CORS headers or it has none. Date-independent. When the file is missing the layer
// is "unavailable": the layer list disables it with a reason and, if it's switched on anyway
// (e.g. from a shared link), the status bar says so. Never fetches the origin host.
import VectorLayer from "ol/layer/Vector";
import VectorSource from "ol/source/Vector";
import type { LayerConfig, SnapshotVectorSource } from "../../core/types";
import type { AvailabilityProvider } from "../../services/availability";
import type { SnapshotClient } from "../../services/snapshots";
import { createLayerData } from "../layerData";
import { viewProjection } from "../projection";
import type { LayerFactory } from "../registry";
import { applySymbol, fetchBytes, layerLabel, symbolStyle } from "./vectorShared";

type SnapCfg = LayerConfig & { source: SnapshotVectorSource };

export const MISSING = "The data file of this layer is missing.";

/**
 * Null when the snapshot file is listed in snapshots/index.json, MISSING when
 * the index is there and does not list it. One cached read of the index serves every snapshot layer, so there
 * are no per-file HEAD requests. When the index itself cannot be read the answer is "assume available"; the
 * layer's loader still reports a missing file when the layer is switched on.
 */
export async function snapshotMissing(snapshots: SnapshotClient, file: string): Promise<string | null> {
  const index = await snapshots.index();
  const files: unknown = index?.files;
  if (!files || typeof files !== "object" || Array.isArray(files)) return null;
  return Object.hasOwn(files, file) ? null : MISSING;
}

export const snapshotVectorAvailability: Readonly<AvailabilityProvider> = {
  type: "snapshot-vector",
  check: (cfg, env) => snapshotMissing(env.snapshots, (cfg as SnapCfg).source.file),
};

export const snapshotVectorLayer: LayerFactory = (cfg, inst, _state, ctx) => {
  const c = cfg as SnapCfg;
  const src = c.source;
  const title = layerLabel(c);
  const source = new VectorSource();
  const layer = new VectorLayer({
    source,
    style: symbolStyle(src.symbol),
    ...(c.minZoom != null ? { minZoom: c.minZoom } : {}),
    ...(c.maxZoom != null ? { maxZoom: c.maxZoom } : {}),
  });
  const ctl = new AbortController();
  const data = createLayerData();
  const all = data.load();
  ctx.status({ level: "busy", text: `Loading ${title}…`, uid: inst.uid });
  void (async () => {
    try {
      const bytes = await fetchBytes(ctx.snapshots.url(src.file), ctl.signal);
      const { kmlText, parseGeoJson, parseKml } = await import("./vectorParse");
      const projection = viewProjection(ctx.app);
      const features =
        src.format === "geojson"
          ? parseGeoJson(new TextDecoder().decode(bytes), projection)
          : parseKml(kmlText(bytes), projection);
      if (ctl.signal.aborted) return;
      if (features) {
        applySymbol(features, src.symbol);
        source.addFeatures(features);
        all.done();
      } else all.unknown();
      ctx.clearStatus?.(inst.uid);
    } catch {
      if (ctl.signal.aborted) return;
      all.failed(MISSING);
      ctx.status({ level: "error", text: `${title}: unavailable. ${MISSING}`, uid: inst.uid });
    }
  })();
  return {
    layer,
    update() {},
    dataAt: data.dataAt,
    dispose() {
      ctl.abort();
      data.dispose();
      ctx.clearStatus?.(inst.uid);
      source.dispose();
    },
  };
};
