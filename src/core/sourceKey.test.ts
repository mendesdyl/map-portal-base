import { describe, expect, it } from "vitest";
import { sourceKey } from "./sourceKey";
import type { LayerSource } from "./types";

const key = (source: unknown) => sourceKey(source as LayerSource);

describe("sourceKey", () => {
  it("names the data set, not the variable or the tile", () => {
    const time = { code: "d", step: "P1D" };
    const url =
      "https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/SST/default/{YYYY}-{MM}-{DD}/GoogleMapsCompatible_Level7/{z}/{y}/{x}.png";
    expect(key({ type: "gibs-wmts", url, layer: "SST", time })).toBe("gibs/SST");
    expect(key({ type: "xyz-time", url, time })).toBe("gibs/SST");
    expect(key({ type: "xyz-time", url: "https://t/{z}/{y}/{x}.png", time })).toBeNull();
    expect(key({ type: "arcgis-image", url: "https://a/ImageServer/exportImage", time })).toBe(
      "https://a/ImageServer",
    );
  });
  it("names a THREDDS file that holds every date, but not a folder of dated files", () => {
    const wms = { type: "thredds-wms", base: "https://h/thredds/wms/UOHC/", layer: "D20" };
    expect(key({ ...wms, time: { code: "T", fileBase: "UOHC.nc", step: "P1D" } })).toBe(
      "https://h/thredds/wms/UOHC/UOHC.nc",
    );
    expect(key({ ...wms, time: { code: "d", fileBase: "<fbftag>.nc", step: "P1D" } })).toBeNull();
  });
});
