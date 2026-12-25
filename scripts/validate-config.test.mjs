import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  crossChecks,
  readerChecks,
  serviceChecks,
  toolkitChecks,
  uniqueIdChecks,
  unitsChecks,
  userDataChecks,
  validate,
  withSource,
} from "./validate-config.mjs";

const base = () =>
  new Map([
    [
      "app.json",
      { layerFiles: ["layers/a.json"], basemaps: [{ id: "b" }], defaultBasemap: "b", featuredLayers: ["x"] },
    ],
    ["layers/a.json", { layers: [{ id: "x", legacyId: "X", style: { palette: "p" } }] }],
    ["layertree.json", { groups: [{ id: "g", layers: ["x"] }] }],
    ["palettes.json", { palettes: [{ id: "p" }] }],
  ]);

describe("crossChecks", () => {
  it("accepts consistent files", () => {
    expect(crossChecks(base())).toEqual([]);
  });
  it("catches duplicate ids and legacy ids across files", () => {
    const d = base();
    d.get("app.json").layerFiles.push("layers/b.json");
    d.set("layers/b.json", { layers: [{ id: "x", legacyId: "X" }] });
    expect(crossChecks(d)).toEqual([
      'layers/b.json: duplicate layer id "x" (also in layers/a.json)',
      'layers/b.json: duplicate legacyId "X"',
    ]);
  });
  it("catches dangling references", () => {
    const d = base();
    d.get("app.json").defaultBasemap = "nope";
    d.get("app.json").featuredLayers = ["missing"];
    d.get("layertree.json").groups[0].layers.push("ghost");
    d.get("layers/a.json").layers[0].style.palette = "nopal";
    d.get("app.json").layerFiles.push("layers/none.json");
    expect(crossChecks(d)).toEqual([
      "app.json layerFiles: layers/none.json not found",
      'app.json: defaultBasemap "nope" not in basemaps',
      'app.json featuredLayers: unknown layer "missing"',
      'layertree.json g: unknown layer "ghost"',
      'layers/a.json x: palette "nopal" not in palettes.json',
    ]);
  });
});

describe("toolkitChecks", () => {
  const sources = new Map([["a", { type: "arcgis-mapserver" }]]);
  const app = { toolkitFile: "toolkit.json" };
  const ok = () => ({
    modules: [{ id: "w", type: "services", layers: [{ layer: "a" }] }],
  });
  it("accepts a consistent file", () => {
    expect(toolkitChecks(app, ok(), sources)).toEqual([]);
  });
  it("catches unknown layers, duplicates and a missing file", () => {
    const d = ok();
    d.modules[0].layers.push({ layer: "nope" });
    d.modules.push({ id: "w", type: "links" });
    expect(toolkitChecks(app, d, sources)).toEqual([
      'toolkit.json module "w": unknown layer "nope"',
      'toolkit.json: duplicate module id "w"',
    ]);
    expect(toolkitChecks(app, undefined, sources)).toEqual(["app.json toolkitFile: toolkit.json not found"]);
  });
});

describe("userDataChecks", () => {
  const ud = () => ({
    marker: {
      minSize: 10,
      maxSize: 60,
      defaultSize: 20,
      defaultIcon: "a",
      defaultColor: "c",
      lineColor: "c",
    },
    icons: [{ id: "a" }, { id: "b" }],
    colors: [{ id: "c" }],
  });
  const app = { userDataFile: "userdata.json" };
  it("accepts a consistent file", () => {
    expect(userDataChecks(app, ud())).toEqual([]);
  });
  it("catches duplicates, unknown defaults, bad sizes and a missing file", () => {
    const d = ud();
    d.icons.push({ id: "a" });
    d.marker.defaultIcon = "zz";
    d.marker.defaultSize = 99;
    expect(userDataChecks(app, d)).toHaveLength(3);
    expect(userDataChecks(app, undefined)[0]).toMatch(/not found/);
  });
});

describe("uniqueIdChecks", () => {
  it("accepts unique ids and no file", () => {
    expect(uniqueIdChecks(undefined, undefined, "steps", "step")).toEqual([]);
    expect(uniqueIdChecks("tour.json", { steps: [{ id: "a" }, { id: "b" }] }, "steps", "step")).toEqual([]);
  });
  it("catches duplicates and a missing file", () => {
    expect(uniqueIdChecks("tour.json", { steps: [{ id: "a" }, { id: "a" }] }, "steps", "step")).toHaveLength(
      1,
    );
    expect(uniqueIdChecks("notices.json", undefined, "notices", "notice")[0]).toMatch(/not found/);
  });
});

describe("unitsChecks", () => {
  const app = { unitsFile: "units.json" };
  const used = new Map([
    ["m", ["a", "b"]],
    ["psu", ["c"]],
  ]);
  it("accepts a glossary that covers every unit used", () => {
    const doc = { units: { m: { name: "meters" }, psu: { name: "practical salinity units" } } };
    expect(unitsChecks(app, doc, used)).toEqual([]);
  });
  it("fails for a unit with no entry or an empty name", () => {
    expect(unitsChecks(app, { units: { m: { name: "meters" } } }, used)).toEqual([
      'units.json: no entry for unit "psu" (used by c)',
    ]);
    expect(unitsChecks(app, { units: { m: { name: "" }, psu: { name: "x" } } }, used)).toHaveLength(1);
  });
  it("fails when layers use units but no glossary is named, or the file is missing", () => {
    expect(unitsChecks({}, undefined, used)[0]).toMatch(/no unitsFile/);
    expect(unitsChecks(app, undefined, used)).toEqual(["app.json unitsFile: units.json not found"]);
  });
  it("needs nothing when no layer has units", () => {
    expect(unitsChecks({}, undefined, new Map())).toEqual([]);
  });
});

describe("serviceChecks", () => {
  const app = {
    servicesFile: "services.json",
    layerFiles: ["a.json"],
    hosts: { "cors.example": { cors: true, service: "s" }, "plain.example": { cors: false } },
  };
  const docs = (layer, services = [{ id: "s" }]) =>
    new Map([
      ["services.json", { services }],
      ["a.json", { layers: [{ id: "x", source: { type: "kml" }, ...layer }] }],
    ]);
  const gibs = (host) => ({ type: "gibs-wmts", url: `https://${host}/t`, colormap: `https://${host}/c.xml` });

  it("accepts known services on CORS hosts", () => {
    expect(serviceChecks(app, docs({ fallbacks: [{ service: "s", source: gibs("cors.example") }] }))).toEqual(
      [],
    );
  });
  it("catches unknown services, non-CORS repainted sources and reversed dates", () => {
    const errors = serviceChecks(
      app,
      docs({
        service: "nope",
        fallbacks: [
          { service: "s", source: gibs("plain.example"), start: "2020-01-02", end: "2020-01-01" },
          { service: "gone", source: { type: "xyz-time", url: "https://plain.example/t" } },
        ],
      }),
    ).join("\n");
    expect(errors).toMatch(/unknown service "nope"/);
    expect(errors).toMatch(/fallbacks\[1\]: unknown service "gone"/);
    expect(errors).toMatch(/"plain.example" is not marked cors/);
    expect(errors).toMatch(/start is after end/);
  });
  it("takes a path on the site itself for readable, whoever draws it", () => {
    const own = { type: "own", url: "/tiles/{z}/{x}/{y}.png", colormap: "https://plain.example/c.xml" };
    expect(serviceChecks(app, docs({ source: own }), new Set(["own"]))).toEqual([
      'a.json x: host "plain.example" is not marked cors: true',
    ]);
  });
  it("names the layer and the field of an address that is none, and goes on with the rest", () => {
    const errors = serviceChecks(
      app,
      docs({
        source: { type: "gibs-wmts", url: "tiles/{z}/{x}/{y}.png", colormap: "https://plain.example/c.xml" },
        fallbacks: [
          { service: "gone", source: { ...gibs("cors.example"), colormap: "https://" } },
          { service: "s", source: { ...gibs("cors.example"), colormap: "//cors.example/c.xml" } },
        ],
      }),
    );
    expect(errors).toEqual([
      'a.json x: source.url: "tiles/{z}/{x}/{y}.png" is not a full address (https://…) or a path that starts with "/" or "./"',
      'a.json x: host "plain.example" is not marked cors: true',
      'a.json x fallbacks[0]: unknown service "gone"',
      'a.json x fallbacks[0]: source.colormap: "https://" is not a full address (https://…) or a path that starts with "/" or "./"',
    ]);
  });
  it("catches a query key without a parameter name and a bad key pattern", () => {
    const errors = serviceChecks(app, docs({}, [{ id: "s", key: { in: "query", pattern: "(" } }]));
    expect(errors).toHaveLength(2);
  });
});

describe("readerChecks", () => {
  const app = { layerFiles: ["a.json"] };
  const docs = (parser) =>
    new Map([
      ["a.json", { layers: [{ id: "x", popup: { live: { url: "https://a.b/", parser } } }, { id: "y" }] }],
    ]);
  it("wants a reader that a feature brings", () => {
    expect(readerChecks(app, docs("own"), ["own"])).toEqual([]);
    expect(readerChecks(app, docs("onw"), ["own", "other"])).toEqual([
      'a.json x: popup.live.parser: no reader "onw" (known: own, other). Add --reader for one that a feature brings',
    ]);
    expect(readerChecks(app, docs("own"), []).join()).toContain("known: none");
  });
  it("is part of the whole check", () => {
    const all = base();
    all.get("layers/a.json").layers[0].popup = { live: { url: "https://a.b/", parser: "own" } };
    expect(crossChecks(all).join()).toContain('no reader "own"');
    expect(crossChecks(all, undefined, ["own"])).toEqual([]);
  });
});

describe("a source type that a feature brings", () => {
  const PINS = "src/fixtures/pins.source.schema.json";
  let configDir;
  beforeEach(async () => {
    configDir = await mkdtemp(path.join(tmpdir(), "config-"));
    await cp("public/config", configDir, { recursive: true });
  });
  afterEach(() => rm(configDir, { recursive: true }));

  /** The demo's config with one more layer. */
  async function addLayer(source) {
    const file = path.join(configDir, "layers/reference.json");
    const doc = JSON.parse(await readFile(file, "utf8"));
    const { id: _id, legacyId: _legacy, popup: _popup, source: _source, ...rest } = doc.layers[0];
    doc.layers.push({ ...rest, id: "pinned", source });
    await writeFile(file, JSON.stringify(doc));
  }

  it("is refused without its schema, and checked with it", async () => {
    await addLayer({ type: "pins", pins: [{ at: [1, 2], value: 3 }] });
    expect((await validate({ configDir })).errors.join()).toContain("allowed values");
    expect((await validate({ configDir, sources: [PINS] })).errors).toEqual([]);
  });
  it("reports a mistake in its own options", async () => {
    await addLayer({ type: "pins", pins: [{ at: [1], value: "3" }] });
    const errors = (await validate({ configDir, sources: [PINS] })).errors.join("\n");
    expect(errors).toContain("source/pins/0/at: must NOT have fewer than 2 items");
    expect(errors).toContain("source/pins/0/value: must be number");
  });

  const layers = () => ({ $defs: { source: { properties: { type: { enum: ["kml"] } }, allOf: [] } } });
  it("needs a name of its own", () => {
    const schema = (type) => ({ properties: { type: { const: type } } });
    expect(() => withSource(layers(), "a.json", {})).toThrow("a.json: properties.type.const");
    expect(() => withSource(layers(), "a.json", schema("kml"))).toThrow('"kml" already has a schema');
    const before = layers();
    expect(withSource(before, "a.json", schema("own")).$defs.source.properties.type.enum).toEqual([
      "kml",
      "own",
    ]);
    expect(before).toEqual(layers());
  });
});

describe("a portal's own colours (app.json ui.look)", () => {
  let configDir;
  beforeEach(async () => {
    configDir = await mkdtemp(path.join(tmpdir(), "config-"));
    await cp("public/config", configDir, { recursive: true });
  });
  afterEach(() => rm(configDir, { recursive: true }));

  async function errorsWith(look) {
    const file = path.join(configDir, "app.json");
    const doc = JSON.parse(await readFile(file, "utf8"));
    await writeFile(file, JSON.stringify({ ...doc, ui: { ...doc.ui, look } }));
    return (await validate({ configDir })).errors.join("\n");
  }

  it("may be any accent, and a tint on which text stays readable", async () => {
    const accent = { light: "#a63c00", dark: "#ff9d4d" };
    expect(await errorsWith({ accent, tint: { light: "#FDFBF8", dark: "#181410" } })).toBe("");
    // The limits themselves: e2e/visual/contrast.spec.ts measures these two.
    expect(await errorsWith({ tint: { light: "#f8f8f8", dark: "#181818" } })).toBe("");
  });
  it("may not be a tint that is too dark for the light theme, or too light for the dark one", async () => {
    expect(await errorsWith({ tint: { light: "#fff7ff" } })).toContain("app.json/ui/look/tint/light");
    expect(await errorsWith({ tint: { dark: "#190000" } })).toContain("app.json/ui/look/tint/dark");
  });
});
