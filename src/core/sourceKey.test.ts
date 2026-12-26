import { describe, expect, it } from "vitest";
import { sourceKey } from "./sourceKey";
import type { LayerSource } from "./types";

const key = (source: unknown) => sourceKey(source as LayerSource);

describe("sourceKey", () => {
  it("names the data set, not the variable or the tile", () => {
    const time = { step: "P1D" };
    const url =
      "https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/SST/default/{YYYY}-{MM}-{DD}/GoogleMapsCompatible_Level7/{z}/{y}/{x}.png";
    expect(key({ type: "gibs-wmts", url, layer: "SST", time })).toBe("gibs/SST");
    expect(key({ type: "xyz-time", url, time })).toBe("gibs/SST");
    expect(key({ type: "xyz-time", url: "https://t/{z}/{y}/{x}.png", time })).toBeNull();
    // The same data set on the service's grid in degrees.
    for (const grid of ["1km", "250m", "31.25m"]) {
      const inDegrees = url.replace("epsg3857", "epsg4326").replace("GoogleMapsCompatible_Level7", grid);
      expect(key({ type: "gibs-wmts", url: inDegrees, layer: "SST", time }), grid).toBe("gibs/SST");
    }
    expect(key({ type: "arcgis-image", url: "https://a/ImageServer/exportImage", time })).toBe(
      "https://a/ImageServer",
    );
  });
});
