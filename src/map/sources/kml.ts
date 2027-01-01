// "kml": daily (or static) KML/KMZ overlays read in the browser. The URL comes from the time engine for
// what the layer shows and is requested again when that changes. A host that
// sends no CORS headers can only be read from a snapshot (source.snapshot), else the layer is
// unavailable. Never sets crossOrigin on anything: this family fetches text, it doesn't draw images.
import VectorLayer from "ol/layer/Vector";
import VectorSource from "ol/source/Vector";
import { failed } from "../../core/answer";
import { isCorsHost } from "../../core/config";
import { todayUtc } from "../../core/dates";
import type { KmlSource, LayerConfig, When } from "../../core/types";
import type { AvailabilityProvider } from "../../services/availability";
import { isSilence, silenceLimit, whyNoAnswer } from "../../services/request";
import { overlayUrls } from "../../time/datedUrl";
import { hasTimeTokens } from "../../time/template";
import { whenText } from "../../time/window";
import { createLayerData } from "../layerData";
import { viewProjection } from "../projection";
import type { LayerFactory } from "../registry";
import { applySymbol, fetchBytes, HttpError, layerLabel, saysUnread, symbolStyle } from "./vectorShared";

type KmlCfg = LayerConfig & { source: KmlSource };

/** Why this layer can't be read, or null. Pure: depends on config only. */
export function kmlUnavailable(cfg: KmlCfg, app: Parameters<typeof isCorsHost>[0]): string | null {
  const src = cfg.source;
  if (src.snapshot || isCorsHost(app, src.url)) return null;
  return "The data host does not allow browsers to read it, and no snapshot is configured.";
}

export const kmlAvailability: Readonly<AvailabilityProvider> = {
  type: "kml",
  check: (cfg, env) => kmlUnavailable(cfg as KmlCfg, env.app),
};

export const kmlLayer: LayerFactory = (cfg, inst, when, ctx) => {
  const c = cfg as KmlCfg;
  const src = c.source;
  const title = layerLabel(c);
  const source = new VectorSource();
  const layer = new VectorLayer({
    source,
    style: symbolStyle(src.symbol),
    ...(c.minZoom != null ? { minZoom: c.minZoom } : {}),
    ...(c.maxZoom != null ? { maxZoom: c.maxZoom } : {}),
  });
  let key = "";
  let abort: AbortController | null = null;

  const blocked = kmlUnavailable(c, ctx.app);
  if (blocked) {
    ctx.status({ level: "error", text: `${title}: unavailable. ${blocked}`, uid: inst.uid });
    return {
      layer,
      update() {},
      dataAt: () => failed(blocked),
      dispose: () => ctx.clearStatus?.(inst.uid),
    };
  }

  const data = createLayerData();
  const load = (shown: When) => {
    const urls = src.snapshot
      ? [ctx.snapshots.url(src.snapshot)]
      : overlayUrls(src, shown, todayUtc(), Date.now());
    const k = urls[urls.length - 1] ?? "";
    if (k === key) return;
    key = k;
    abort?.abort();
    const ctl = (abort = new AbortController());
    source.clear();
    const all = data.load();
    ctx.status({ level: "busy", text: `Loading ${title}…`, uid: inst.uid });
    void (async () => {
      let lastError: unknown;
      for (const url of urls) {
        try {
          const bytes = await fetchBytes(url, silenceLimit(ctx.app), ctl.signal);
          const { kmlText, parseKml } = await import("./vectorParse");
          const { features, unread } = parseKml(kmlText(bytes), viewProjection(ctx.app));
          if (ctl.signal.aborted) return;
          ctx.clearStatus?.(inst.uid);
          applySymbol(features, src.symbol);
          source.addFeatures(features);
          // A file that is read in part draws what it has, and nobody knows what else there is.
          if (unread) {
            all.unknown();
            ctx.status(saysUnread(title, unread, inst.uid));
          } else all.done();
          return;
        } catch (e) {
          if (ctl.signal.aborted) return;
          lastError = e;
          if (isSilence(e)) break; // the next one would be asked of the same server
        }
      }
      const missing = lastError instanceof HttpError && lastError.status === 404;
      const dated = hasTimeTokens(src.url);
      const what = dated ? ` for ${whenText(shown)}` : "";
      const why = lastError instanceof HttpError ? `HTTP ${lastError.status}` : lastError;
      all.failed(missing ? `no file${what}` : whyNoAnswer(why));
      ctx.status({
        level: "error",
        text: missing
          ? `${title}: no file${what}`
          : `${title}: could not load${what} (${(lastError as Error)?.message ?? "error"})`,
        uid: inst.uid,
        ...(missing && dated ? { noData: { layerId: c.id, when: shown } } : {}),
      });
    })();
  };

  load(when);
  return {
    layer,
    update: (_inst, next) => load(next),
    dataAt: data.dataAt,
    dispose() {
      abort?.abort();
      data.dispose();
      ctx.clearStatus?.(inst.uid);
      source.dispose();
    },
  };
};
