// "What is here?": a click asks every provider that applies to a layer, and each answer keeps its own outcome.
// One provider that fails never hides what another found, and never reads as "nothing here".
import type OlMap from "ol/Map";
import { failed, type Answer, type Failed } from "../core/answer";
import type { AppConfig, LayerConfig, LayerInstance, LonLat, SourceTraits, When } from "../core/types";
import { REQUEST_LIMIT_MS, startLimit, whyNoAnswer } from "../services/request";
import type { HitFeature } from "./featureHits";

export interface IdentifyRequest {
  app: AppConfig;
  /** The layer as it is drawn now: a replacement service has its own source. */
  cfg: LayerConfig;
  inst: LayerInstance;
  /** The window that the map drew the layer for, however long ago: one day or slot, or the window it takes. */
  when: When;
  lonLat: LonLat;
  /** The point on the map element, for what is already drawn there. */
  pixel: [number, number];
  /**
   * Metres per pixel at the equator, whatever the map is drawn in, to turn a pixel tolerance into ground distance:
   * at a latitude, a pixel is as wide as this times its cosine.
   */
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

/** Nobody knows whether there is something: the layer was not asked, or cannot say. The popup leaves it out. */
export type Unknown = { kind: "unknown" };
/** What a provider of features gives. */
export type FeatureAnswer = Answer<HitFeature> | Unknown;

interface ProviderBase<A> {
  id: string;
  /** Whether to ask about this layer. */
  applies(cfg: LayerConfig, traits: SourceTraits): boolean;
  /**
   * `none` only when the source really answered that it has nothing here. Throwing is the same as `failed`.
   * An answer that is there at once (not a promise) lets the popup open at once.
   */
  identify(request: IdentifyRequest): A | Promise<A>;
}

/** Reads the layer's value at the point: one row under "Values". */
export type ValueProvider = ProviderBase<Answer<PointValue>> & { gives: "value" };
/** Finds features at the point: one page each, laid out by the layer's `popup` config. */
export type FeatureProvider = ProviderBase<FeatureAnswer> & { gives: "features" };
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
export function ask<A>(
  provider: Pick<ProviderBase<A>, "identify">,
  request: IdentifyRequest,
  limitMs = REQUEST_LIMIT_MS,
): A | Failed | Promise<A | Failed> {
  const limit = startLimit(limitMs, request.signal);
  try {
    const answer = provider.identify({ ...request, signal: limit.signal });
    if (answer instanceof Promise)
      return limit.race(answer as Promise<A>).catch((e: unknown) => failed(whyNoAnswer(e)));
    limit.end();
    return answer;
  } catch (e) {
    limit.end();
    return failed(whyNoAnswer(e));
  }
}
