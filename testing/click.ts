// A click on the map without a map or a browser, for unit tests of a feature.
import type {
  Answer,
  AppConfig,
  Feature,
  FeatureAnswer,
  IdentifyRequest,
  LayerConfig,
  LonLat,
  PointValue,
} from "../src/index";
import { ask, providersFor } from "../src/map/identify";
import { dayWindow } from "../src/time/window";
import { createRegistry } from "../src/ui/registry";

/**
 * What a click at `lonLat` answers for `layer`: one answer from each identify provider that `features` bring and that
 * applies to it, as the portal gets them. One that throws has failed. `more` fills in what a provider reads of the
 * request besides the layer and the place, such as `when` or `app`; there is no map unless a test gives one.
 */
export function clickAt(
  features: readonly Feature[],
  layer: LayerConfig,
  lonLat: LonLat,
  more: Partial<IdentifyRequest> = {},
): Promise<(FeatureAnswer | Answer<PointValue>)[]> {
  const registry = createRegistry(features);
  const request: IdentifyRequest = {
    app: { hosts: {} } as unknown as AppConfig,
    cfg: layer,
    inst: { uid: layer.id, id: layer.id, opacity: 1, visible: true },
    when: dayWindow("2026-01-01"),
    lonLat,
    pixel: [0, 0],
    resolution: 1000,
    map: undefined as never,
    signal: new AbortController().signal,
    keyed: (url) => url,
    ...more,
  };
  const providers = providersFor(registry.identify(), layer, registry.traits(layer.source.type));
  return Promise.all(
    providers.map(async (provider) => ask<FeatureAnswer | Answer<PointValue>>(provider, request)),
  );
}
