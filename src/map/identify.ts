// "What is here?": a click asks every provider that applies to a layer, and each answer keeps its own outcome.
// One provider that fails never hides what another found, and never reads as "nothing here".
import type OlMap from "ol/Map";
import { failed, type Answer } from "../core/answer";
import type { AppConfig, AppState, LayerConfig, LayerInstance, LonLat, SourceTraits } from "../core/types";
import { REQUEST_LIMIT_MS, startLimit, whyNoAnswer } from "../services/request";
import type { HitFeature } from "./featureHits";

export interface IdentifyRequest {
  app: AppConfig;
  /** The layer as it is drawn now: a replacement service has its own source. */
  cfg: LayerConfig;
  inst: LayerInstance;
  state: AppState;
  lonLat: LonLat;
  /** The point on the map element, for what is already drawn there. */
  pixel: [number, number];
  /** Metres (EPSG:3857) per pixel, to turn a pixel tolerance into ground distance. */
  resolution: number;
  map: OlMap;
  /** Aborted when nobody waits for the answer any more: pass it to `fetch`. */
  signal: AbortSignal;
  /** Adds the user's key to an address of the layer's service. Throws NoKey when it needs one and has none. */
  keyed(url: string): string;
}

export interface PointValue {
  /** In the layer's units. */
  value: number;
  /** The class the value stands for, when the service only has colours: then the value is approximate. */
  interval?: [number | null, number | null];
}

interface ProviderBase<T> {
  id: string;
  /** Whether to ask about this layer. */
  applies(cfg: LayerConfig, traits: SourceTraits): boolean;
  /**
   * `none` only when the source really answered that it has nothing here. Throwing is the same as `failed`.
   * An answer that is there at once (not a promise) lets the popup open at once.
   */
  identify(request: IdentifyRequest): Answer<T> | Promise<Answer<T>>;
}

/** Reads the layer's value at the point: one row under "Values". */
export type ValueProvider = ProviderBase<PointValue> & { gives: "value" };
/** Finds features at the point: one page each, laid out by the layer's `popup` config. */
export type FeatureProvider = ProviderBase<HitFeature> & { gives: "features" };
export type IdentifyProvider = ValueProvider | FeatureProvider;

/** The providers to ask about a layer. One that breaks on the question is asked all the same, and fails. */
export function providersFor(
  all: readonly IdentifyProvider[],
  cfg: LayerConfig,
  traits: SourceTraits,
): IdentifyProvider[] {
  return all.flatMap((provider): IdentifyProvider[] => {
    if (provider.gives === "features" && cfg.popup === false) return [];
    try {
      return provider.applies(cfg, traits) ? [provider] : [];
    } catch (e) {
      const identify = () => failed(whyNoAnswer(e));
      return [{ ...provider, identify }];
    }
  });
}

/** Asks one provider. Never throws, never rejects, and never stays silent: that is a failure after `limitMs`. */
export function ask<T>(
  provider: Pick<ProviderBase<T>, "identify">,
  request: IdentifyRequest,
  limitMs = REQUEST_LIMIT_MS,
): Answer<T> | Promise<Answer<T>> {
  const limit = startLimit(limitMs, request.signal);
  try {
    const answer = provider.identify({ ...request, signal: limit.signal });
    if (answer instanceof Promise) return limit.race(answer).catch((e: unknown) => failed(whyNoAnswer(e)));
    limit.end();
    return answer;
  } catch (e) {
    limit.end();
    return failed(whyNoAnswer(e));
  }
}
