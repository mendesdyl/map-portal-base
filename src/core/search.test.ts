import { describe, expect, it } from "vitest";
import { groupTitles, searchLayers } from "./search";
import type { LayerConfig } from "./types";

const L = (id: string, title: string, extra: Partial<LayerConfig> = {}): LayerConfig => ({
  id,
  title,
  group: "sst",
  kind: "data",
  status: "active",
  source: { type: "arcgis-featureserver", url: "" },
  ...extra,
});
const layers = [
  L("sst-blended", "Blended SST Night", { legacyId: "ghrsstBlendedOSPOd" }),
  L("chl-n20", "Chlorophyll NOAA-20", { group: "oc", description: "<p>Ocean <b>colour</b> from VIIRS</p>" }),
  L("sst-old", "Old SST product", { status: "ended" }),
];

describe("searchLayers", () => {
  it("requires every word", () => {
    expect(searchLayers(layers, "blended night").map((l) => l.id)).toEqual(["sst-blended"]);
    expect(searchLayers(layers, "blended chlorophyll")).toEqual([]);
  });
  it("matches ids, legacy ids and descriptions without HTML", () => {
    expect(searchLayers(layers, "ghrsst").map((l) => l.id)).toEqual(["sst-blended"]);
    expect(searchLayers(layers, "colour viirs").map((l) => l.id)).toEqual(["chl-n20"]);
    expect(searchLayers(layers, "b>")).toEqual([]);
  });
  it("ranks title hits and active layers first", () => {
    expect(searchLayers(layers, "sst").map((l) => l.id)).toEqual(["sst-blended", "sst-old"]);
  });
  it("matches group titles from the tree", () => {
    const g = groupTitles([{ id: "oc", title: "Ocean Color", layers: ["chl-n20"] }]);
    expect(searchLayers(layers, "ocean color", g).map((l) => l.id)).toEqual(["chl-n20"]);
  });
  it("matches version and data type", () => {
    const l = [...layers, L("granule", "Granule", { version: "2.8", dataType: "NRT" })];
    for (const q of ["v2.8", "2.8", "nrt"]) expect(searchLayers(l, q).map((x) => x.id)).toEqual(["granule"]);
  });
  it("matches the data set's id at the service", () => {
    const l = [
      ...layers,
      L("mur", "MUR", { source: { type: "gibs-wmts", layer: "GHRSST_L4_MUR" } as never }),
    ];
    expect(searchLayers(l, "l4_mur").map((x) => x.id)).toEqual(["mur"]);
  });
  it("returns nothing for an empty query", () => {
    expect(searchLayers(layers, "  ")).toEqual([]);
  });
});
