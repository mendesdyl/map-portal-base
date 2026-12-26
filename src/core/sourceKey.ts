// One short, stable name per data set a service draws, so whatever writes coverage.json and the app agree on
// which dates belong to which source. Pure, and free of runtime imports: Node loads it as it is.
import type { LayerSource } from "./types";

/**
 * NASA GIBS layer id and tile grid of a GIBS address, or null for any other address. The grid is named after its depth
 * in Web Mercator ("GoogleMapsCompatible_Level7"), and after the size of its pixels in degrees ("1km").
 */
export function gibsLayer(url: string): { id: string; grid: string; root: string } | null {
  const m =
    /^(https:\/\/gibs[^/]*\/wmts\/epsg(?:3857|4326)\/[^/]+)\/([^/]+)\/default\/.*?(GoogleMapsCompatible_Level\d+|\d+(?:\.\d+)?k?m)\//.exec(
      url,
    );
  return m ? { root: m[1] as string, id: m[2] as string, grid: m[3] as string } : null;
}

/** Key of the source's dates in coverage.json; null when its service publishes no dates we can read. */
export function sourceKey(source: LayerSource): string | null {
  switch (source.type) {
    case "arcgis-image":
      return source.url?.replace(/\/exportImage$/, "") ?? null;
    default: {
      const g = "url" in source && typeof source.url === "string" ? gibsLayer(source.url) : null;
      return g ? `gibs/${g.id}` : null;
    }
  }
}
