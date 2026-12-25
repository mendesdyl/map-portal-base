// The source types that come with the base, as a feature like any other.
import type { SourceTraits } from "../core/types";
import { mapServerQuery } from "../map/arcgisQuery";
import { drawnFeatures } from "../map/featureHits";
import type { IdentifyProvider } from "../map/identify";
import type { LayerFactory } from "../map/registry";
import { gibsValue } from "../map/serviceValue";
import { featureServerAvailability, featureServerLayer, mapServerLayer } from "../map/sources/arcgis";
import { arcgisImageLayer } from "../map/sources/arcgisImage";
import { gibsLayer } from "../map/sources/gibsWmts";
import { kmlAvailability, kmlLayer } from "../map/sources/kml";
import {
  snapshotPointsAvailability,
  snapshotPointsLayer,
  snapshotPointsLegend,
} from "../map/sources/snapshotPoints";
import { snapshotVectorAvailability, snapshotVectorLayer } from "../map/sources/snapshotVector";
import { xyzTimeLayer } from "../map/sources/xyzTime";
import type { AvailabilityProvider } from "../services/availability";
import { createColormaps, type Colormaps } from "../services/gibsColormap";
import type { LegendBuilder } from "../services/legend";
import type { Feature } from "../ui/registry";

interface SourceType {
  factory: LayerFactory;
  traits?: SourceTraits;
  legend?: LegendBuilder;
  availability?: AvailabilityProvider;
  identify?: IdentifyProvider;
}

/** Made for each portal: what its layers and its clicks both need of a service is kept there, and only there. */
const sourceTypes = (colormaps: Colormaps) =>
  ({
    "arcgis-featureserver": { factory: featureServerLayer, availability: featureServerAvailability },
    "arcgis-image": { factory: arcgisImageLayer },
    "arcgis-mapserver": { factory: mapServerLayer, identify: mapServerQuery },
    "gibs-wmts": {
      factory: gibsLayer(colormaps),
      traits: { repainted: true },
      identify: gibsValue(colormaps),
    },
    kml: { factory: kmlLayer, traits: { clickable: true }, availability: kmlAvailability },
    "snapshot-points": {
      factory: snapshotPointsLayer,
      traits: { clickable: true },
      legend: snapshotPointsLegend,
      availability: snapshotPointsAvailability,
    },
    "snapshot-vector": {
      factory: snapshotVectorLayer,
      traits: { clickable: true },
      availability: snapshotVectorAvailability,
    },
    "xyz-time": { factory: xyzTimeLayer },
  }) satisfies Record<string, SourceType>;

export type StandardSource = keyof ReturnType<typeof sourceTypes>;

/** `omit`: types to leave out, for a portal that draws one of them in its own way. */
export function standardSources({ omit = [] }: { omit?: readonly StandardSource[] } = {}): Feature {
  return {
    id: "standard-sources",
    setup(api) {
      for (const [type, def] of Object.entries<SourceType>(sourceTypes(createColormaps()))) {
        if (omit.some((x) => x === type)) continue;
        api.source(type, def.factory, def.traits);
        if (def.legend) api.legend(type, def.legend);
        if (def.availability) api.availability(def.availability);
        if (def.identify) api.identify(def.identify);
      }
      // Whatever type drew them, features on the map can be clicked.
      api.identify(drawnFeatures);
    },
  };
}
