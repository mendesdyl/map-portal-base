// @vitest-environment happy-dom
// The built-in features against the demo's own config: nothing it names may be missing.
import { describe, expect, it } from "vitest";
import gridded from "../../public/config/layers/gridded.json";
import imagery from "../../public/config/layers/imagery.json";
import reference from "../../public/config/layers/reference.json";
import schema from "../../schemas/layers.schema.json";
import type { LayerConfig } from "../core/types";
import { effectivePopup } from "../services/featurePopup";
import { createRegistry } from "../ui/registry";
import { layerTools } from "./layerTools";
import { standardPanels } from "./standardPanels";
import { standardSources } from "./standardSources";

const layers = [gridded, imagery, reference].flatMap((f) => f.layers as unknown as LayerConfig[]);

describe("standardSources", () => {
  it("draws every type the schema allows, so every layer and replacement in the config", () => {
    const r = createRegistry([standardSources()]);
    const types = schema.$defs.source.properties.type.enum;
    for (const type of types) expect(r.factory(type), type).toBeTypeOf("function");
    for (const l of layers)
      for (const { source } of [l, ...(l.fallbacks ?? [])]) expect(types, l.id).toContain(source.type);
  });
  it("lets the user click the features it draws: they show their name and description", () => {
    const r = createRegistry([standardSources()]);
    const popup = (type: string) => effectivePopup({}, r.traits(type));
    for (const type of ["kml", "snapshot-points", "snapshot-vector"])
      expect(popup(type), type).toEqual({ title: ["{name}", "{@id}"], description: "html" });
    for (const type of ["arcgis-featureserver", "arcgis-mapserver", "arcgis-image", "gibs-wmts", "xyz-time"])
      expect(popup(type), type).toBeNull();
  });
  it("omit leaves out everything about a type, so a portal can bring its own", () => {
    const own = () => ({ layer: {} as never, update() {} });
    const r = createRegistry([
      standardSources({ omit: ["gibs-wmts", "kml"] }),
      { id: "own", setup: (api) => api.source("gibs-wmts", own) },
    ]);
    expect(r.factory("gibs-wmts")).toBe(own);
    expect(r.traits("gibs-wmts")).toEqual({});
    expect(r.identify().map((p) => p.id)).toEqual(["arcgis-query", "drawn-features"]);
    expect([r.factory("kml"), r.availability("kml")]).toEqual([undefined, undefined]);
  });
});

describe("standardPanels and layerTools", () => {
  it("bring the panels and buttons in their order", () => {
    const r = createRegistry([standardPanels(), layerTools()]);
    expect(r.panels().map((p) => p.id)).toEqual([
      "layers",
      "active",
      "toolkit",
      "basemaps",
      "cart",
      "userdata",
      "help",
    ]);
    expect(r.layerTools().map((t) => t.id)).toEqual(["palette", "study", "info", "download", "cart"]);
  });
  it("omit leaves some out", () => {
    const r = createRegistry([
      standardPanels({ omit: ["cart", "userdata"] }),
      layerTools({ omit: ["cart", "download"] }),
    ]);
    expect(r.panels().map((p) => p.id)).toEqual(["layers", "active", "toolkit", "basemaps", "help"]);
    expect(r.layerTools().map((t) => t.id)).toEqual(["palette", "study", "info"]);
  });
});
