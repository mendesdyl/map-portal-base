// "snapshot-vector": a vector file shipped with the site in public/snapshots/, because its origin
// sends no CORS headers or it has none. Date-independent. When the file is missing the layer
// is "unavailable": the layer list disables it with a reason and, if it's switched on anyway
// (e.g. from a shared link), the status bar says so. Never fetches the origin host.
import VectorLayer from "ol/layer/Vector";
import VectorSource from "ol/source/Vector";
import type { LayerConfig, SnapshotVectorSource } from "../../core/types";
import type { AvailabilityProvider } from "../../services/availability";
import { isSilence, silenceLimit, whyNoAnswer } from "../../services/request";
import type { SnapshotClient } from "../../services/snapshots";
import { createLayerData } from "../layerData";
import { viewProjection } from "../projection";
import type { LayerFactory } from "../registry";
import { applySymbol, fetchBytes, layerLabel, saysUnread, symbolStyle } from "./vectorShared";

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

/** What to say when the layer's file did not come: the message, and what follows the layer's name in the popup. */
export const notLoaded = (title: string, e: unknown) =>
  isSilence(e)
    ? { text: `${title}: could not load (${(e as Error).message})`, why: whyNoAnswer(e) }
    : { text: `${title}: unavailable. ${MISSING}`, why: MISSING };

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
      const bytes = await fetchBytes(ctx.snapshots.url(src.file), silenceLimit(ctx.app), ctl.signal);
      const { kmlText, parseGeoJson, parseKml } = await import("./vectorParse");
      const projection = viewProjection(ctx.app);
      const { features, unread } =
        src.format === "geojson"
          ? { features: parseGeoJson(new TextDecoder().decode(bytes), projection), unread: null }
          : parseKml(kmlText(bytes), projection);
      if (ctl.signal.aborted) return;
      ctx.clearStatus?.(inst.uid);
      applySymbol(features, src.symbol);
      source.addFeatures(features);
      // A file that is read in part draws what it has, and nobody knows what else there is.
      if (unread) {
        all.unknown();
        ctx.status(saysUnread(title, unread, inst.uid));
      } else all.done();
    } catch (e) {
      if (ctl.signal.aborted) return;
      const { text, why } = notLoaded(title, e);
      all.failed(why);
      ctx.status({ level: "error", text, uid: inst.uid });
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
