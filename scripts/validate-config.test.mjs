import { spawnSync } from "node:child_process";
import { cp, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  crossChecks,
  readerChecks,
  DATE_TOKENS,
  gridChecks,
  projectionAdvice,
  serviceChecks,
  timeChecks,
  toolkitChecks,
  uniqueIdChecks,
  unitsChecks,
  userDataChecks,
  validate,
  WINDOW_TOKENS,
  withSource,
  WORLDS,
} from "./validate-config.mjs";
import { worldOf } from "../src/core/projection";
import * as template from "../src/time/template";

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

describe("timeChecks", () => {
  const XYZ = "https://t.example/{z}/{x}/{y}.png";
  const check = (layer, basemaps = []) =>
    timeChecks(
      { layerFiles: ["a.json"], basemaps },
      new Map([["a.json", { layers: [{ id: "x", ...layer }] }]]),
    );
  const source = (url, time, type = "xyz-time") => ({ source: { type, url, ...(time ? { time } : {}) } });
  const days = { step: "P1D", window: { day: { min: 1, max: 31 } } };
  const minutes = { step: "PT10M", window: { minute: { min: 10, max: 1440 } } };

  it("knows the tokens that the portal fills in", () => {
    expect(DATE_TOKENS).toEqual(template.DATE_TOKENS);
    expect(WINDOW_TOKENS).toEqual(template.WINDOW_TOKENS);
  });

  it("accepts every token that it documents", () => {
    const tokens = [...DATE_TOKENS.flatMap((t) => [t, `start:${t}`, `end:${t}`]), ...WINDOW_TOKENS];
    const all = tokens.map((t) => `{${t}}`).join("");
    const url = `https://t.example/{key}/${all}/{z}/{x}/{y}/{-y}`;
    const downloads = [
      { id: "d", url: `https://d.example/${all}/{west},{south},{east},{north}`, filename: all },
    ];
    expect(check({ ...source(url, days), downloads })).toEqual([]);
    expect(check(source("./{YYYYMMDD}.kml", undefined, "kml"))).toEqual([]);
  });

  it("names a token that nobody fills in, wherever it stands", () => {
    const layer = {
      source: {
        type: "kml",
        url: "https://k.example/{YYYYMMD}.kml",
        todayUrl: "https://k.example/{now}.kml",
      },
      fallbacks: [{ source: { type: "gibs-wmts", url: `${XYZ}?{start:DAY}` } }],
      downloads: [{ id: "file", url: "https://d.example/{z}", filename: "{date}.nc" }],
    };
    expect(check(layer, [{ id: "b", url: "https://b.example/{YYYY}/{date}", labelsUrl: "{q}" }])).toEqual([
      "app.json basemap b: url: unknown token {YYYY}",
      "app.json basemap b: labelsUrl: unknown token {q}",
      "a.json x: source.url: unknown token {YYYYMMD}",
      "a.json x: source.todayUrl: unknown token {now}",
      "a.json x fallbacks[0]: source.url: unknown token {start:DAY}",
      "a.json x downloads.file: url: unknown token {z}",
      "a.json x downloads.file: filename: unknown token {date}",
    ]);
  });

  it("leaves the address of a source type that a feature brings to the feature", () => {
    expect(check(source("https://p.example/{anything}", days, "pins"))).toEqual([]);
  });

  it("wants the shortest length before the longest", () => {
    const time = { step: "PT10M", window: { day: { min: 5, max: 2 }, minute: { min: 60, max: 30 } } };
    expect(check(source("https://p.example/", time, "pins"))).toEqual([
      "a.json x: time.window.day: min 5 is more than max 2",
      "a.json x: time.window.minute: min 60 is more than max 30",
    ]);
  });

  it("wants minutes in a window exactly when the step is shorter than a day", () => {
    const pins = (time) => check(source("https://p.example/", time, "pins"));
    for (const step of ["PT10M", "PT1H"]) {
      expect(pins({ ...minutes, step })).toEqual([]);
      expect(pins({ ...days, step })).toEqual([
        `a.json x: time.window: the step ${step} is shorter than a day, so say which minutes it takes`,
      ]);
    }
    for (const step of ["P1D", "P1M", "P1Y", "P1DT12H"]) {
      expect(pins({ ...days, step })).toEqual([]);
      expect(pins({ ...minutes, step })).toEqual([
        `a.json x: time.window.minute: needs a step shorter than a day, not ${step}`,
      ]);
    }
  });

  it("wants a window in the address of a layer that takes one, or it would show one day as if it were all", () => {
    const wrong = "source.url: the layer takes a window, but its address has no {start}, {days} or {minutes}";
    expect(check(source(`${XYZ}?d={YYYYMMDD}&e={end}`, days))).toEqual([`a.json x: ${wrong}`]);
    expect(check({ ...source(XYZ), fallbacks: [source(XYZ, minutes)] })).toEqual([
      `a.json x fallbacks[0]: ${wrong}`,
    ]);
    for (const token of ["{start}", "{start:YYYYMMDD}", "{days}", "{minutes}"])
      expect(check(source(`${XYZ}?t=${token}`, days))).toEqual([]);
    // This one gets the start and the end as a parameter.
    expect(check(source("https://i.example/exportImage", days, "arcgis-image"))).toEqual([]);
  });
});

describe("projections and tile grids", () => {
  const HALF = 20037508.342789244;
  const degrees = {
    origin: [-180, 90],
    extent: [-180, -90, 180, 90],
    levels: 7,
    zoomOffset: 0,
    resolution: 0.5625,
  };
  const metres = { origin: [-HALF, HALF], extent: [-HALF, -HALF, HALF, HALF], levels: 7, zoomOffset: 0 };
  const files = (source, more = {}) => {
    const app = { layerFiles: ["a.json"], ...more };
    return [
      app,
      new Map([
        ["app.json", app],
        ["a.json", { layers: [{ id: "x", source }] }],
      ]),
    ];
  };
  const inDegrees = { type: "gibs-wmts", projection: "EPSG:4326", tileSize: 512, maxZoom: 6, grid: degrees };
  const grid = (change, source = inDegrees) =>
    gridChecks(...files({ ...source, grid: { ...source.grid, ...change } })).join("\n");

  it("knows the worlds that the map draws", () => {
    for (const [code, world] of Object.entries(WORLDS))
      world.forEach((v, i) => expect(v).toBeCloseTo(worldOf(code).extent[i], 6));
  });

  it("accepts the usual tiles, a grid in either projection, and one that reaches over the edge", () => {
    expect(gridChecks(...files({ type: "xyz-time", projection: "EPSG:4326", tileSize: 512 }))).toEqual([]);
    expect(grid({})).toBe("");
    expect(grid({ extent: [-180, -198, 396, 90], resolution: undefined })).toBe("");
    expect(grid({}, { type: "gibs-wmts", maxZoom: 6, grid: metres })).toBe("");
    expect(grid({ extent: [1e6, 5e6, 1.2e6, 5.3e6] }, { type: "xyz-time", grid: metres })).toBe("");
  });

  it.each([
    [
      { extent: metres.extent, origin: metres.origin },
      "extent: [",
      "is not in degrees, the units of EPSG:4326",
    ],
    [{ extent: [-180, 90, 180, -90] }, "extent: goes from left to right", "[left, bottom, right, top]"],
    [{ origin: [-180, -90] }, "origin: [-180,-90]", "not the top left corner"],
    [{ resolution: 156543 }, "resolution: 156543", "is not in degrees per pixel"],
    [{ levels: 9 }, "levels: 9 levels go from 0 to 8", "but maxZoom is 6"],
  ])("refuses a grid in degrees that cannot be: %o", (change, ...parts) => {
    for (const part of ["a.json x: grid.", ...parts]) expect(grid(change)).toContain(part);
  });

  it("refuses degrees in a grid of metres, also of a basemap and a replacement", () => {
    const source = { type: "xyz-time", projection: "EPSG:3857", grid: { ...degrees } };
    expect(grid({}, source)).toContain("is not in metres, the units of EPSG:3857");
    const [app, docs] = files({ type: "kml" }, { basemaps: [{ id: "b", maxZoom: 6, grid: degrees }] });
    docs.get("a.json").layers[0].fallbacks = [{ source }];
    expect(gridChecks(app, docs).map((e) => e.split(":")[0])).toEqual([
      "app.json basemap b",
      "a.json x fallbacks[0]",
    ]);
  });

  it("advises against tiles in another projection than the map's, and says so of nothing else", () => {
    const basemaps = [{ id: "b" }, { id: "c", projection: "EPSG:4326" }];
    const named = (source, map) =>
      projectionAdvice(...files(source, { basemaps, ...(map ? { map: { projection: map } } : {}) })).map(
        (a) => a.split(":")[0],
      );
    expect(named(inDegrees)).toEqual(["app.json basemap c", "a.json x"]);
    expect(named(inDegrees, "EPSG:4326")).toEqual(["app.json basemap b"]);
    // These are asked for in the projection of the map, whatever it is.
    for (const type of ["arcgis-image", "arcgis-mapserver", "arcgis-featureserver", "kml", "pins"])
      expect(named({ type }, "EPSG:4326"), type).toEqual(["app.json basemap b"]);
    expect(named({ type: "arcgis-mapserver", tiled: true }, "EPSG:4326")).toContain("a.json x");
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

describe("time.window in the schema", () => {
  let configDir;
  beforeEach(async () => {
    configDir = await mkdtemp(path.join(tmpdir(), "config-"));
    await cp("public/config", configDir, { recursive: true });
  });
  afterEach(() => rm(configDir, { recursive: true }));
  const errors = async (window) => {
    const file = path.join(configDir, "layers/imagery.json");
    const doc = JSON.parse(await readFile("public/config/layers/imagery.json", "utf8"));
    const geo = doc.layers.find((l) => l.source.time.step === "PT10M");
    geo.source.url += "?from={start}";
    geo.source.time.window = window;
    await writeFile(file, JSON.stringify(doc));
    return (await validate({ configDir })).errors;
  };
  it("takes 1 to 31 days and 10 to 1440 minutes", async () => {
    const day = { min: 1, max: 31 };
    const minute = { min: 10, max: 1440 };
    expect(await errors({ day, minute })).toEqual([]);
    expect(await errors({ minute })).toEqual([]);
    for (const bad of [
      {},
      { minute, hour: day },
      { minute: { min: 9, max: 60 } },
      { minute: { min: 10, max: 1441 } },
      { minute: { min: 10.5, max: 60 } },
      { minute: { max: 60 } },
      { minute, day: { min: 0, max: 31 } },
      { minute, day: { min: 1, max: 32 } },
    ])
      expect(await errors(bad), JSON.stringify(bad)).not.toEqual([]);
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

describe("what a portal adds to the config", () => {
  let dir;
  let configDir;
  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "config-"));
    configDir = path.join(dir, "config");
    await cp("public/config", configDir, { recursive: true });
  });
  afterEach(() => rm(dir, { recursive: true }));

  /** Writes a schema and gives its path. */
  async function schema(name, body) {
    const file = path.join(dir, name);
    await writeFile(file, JSON.stringify({ type: "object", ...body }));
    return file;
  }
  async function edit(name, change) {
    const file = path.join(configDir, name);
    const doc = JSON.parse(await readFile(file, "utf8"));
    change(doc);
    await writeFile(file, JSON.stringify(doc));
  }
  const own = { properties: { credit: { type: "string", minLength: 3 } }, required: ["credit"] };

  it("own fields on every layer, which it can require", async () => {
    const layerFields = [await schema("credit.schema.json", own)];
    const missing = (await validate({ configDir, layerFields })).errors;
    expect(missing[0]).toMatch(/^layers\/\w+\.json\/layers\/0: must have required property 'credit'/);
    for (const file of ["gridded", "imagery", "reference"])
      await edit(`layers/${file}.json`, ({ layers }) => layers.forEach((l) => (l.credit = "Who")));
    expect((await validate({ configDir, layerFields })).errors).toEqual([]);
    expect((await validate({ configDir })).errors[0]).toContain("must NOT have additional properties");
    await edit("layers/imagery.json", ({ layers }) => (layers[0].credit = "W"));
    expect((await validate({ configDir, layerFields })).errors).toEqual([
      expect.stringContaining("layers/imagery.json/layers/0/credit: must NOT have fewer than 3 characters"),
    ]);
  });

  it("own fields in app.json, but not one that the base has", async () => {
    const appFields = [await schema("app-more.schema.json", own)];
    expect((await validate({ configDir, appFields })).errors.join()).toContain("required property 'credit'");
    await edit("app.json", (app) => (app.credit = "Who"));
    expect((await validate({ configDir, appFields })).errors).toEqual([]);
    const taken = await schema("taken.schema.json", { properties: { title: {} } });
    await expect(validate({ configDir, appFields: [taken] })).rejects.toThrow(
      '"title" is a field of the base',
    );
    const empty = await schema("empty.schema.json", {});
    await expect(validate({ configDir, appFields: [empty] })).rejects.toThrow(
      "properties must name the fields",
    );
  });

  it("own files, each with a schema that somebody gave", async () => {
    const views = path.join(configDir, "views.json");
    await writeFile(views, JSON.stringify({ $schema: "../schemas/views.schema.json", views: 1 }));
    expect((await validate({ configDir })).errors).toEqual([
      "views.json: there is no schema called views.schema.json",
    ]);
    const schemas = [
      await schema("views.schema.json", { properties: { $schema: {}, views: { type: "array" } } }),
    ];
    expect((await validate({ configDir, schemas })).errors.join()).toContain(
      "views.json/views: must be array",
    );
    await writeFile(views, JSON.stringify({ $schema: "../schemas/views.schema.json", views: [] }));
    expect((await validate({ configDir, schemas })).errors).toEqual([]);
  });

  it("the projection of the map, and advice about each layer in the other one", async () => {
    expect(await validate({ configDir })).toMatchObject({ errors: [], advice: [] });
    await edit("app.json", (app) => (app.map = { projection: "EPSG:4326" }));
    const { errors, advice } = await validate({ configDir });
    expect(errors).toEqual([]);
    expect(advice.join("\n")).toContain("layers/gridded.json sst-mur: its tiles are in EPSG:3857");
    await edit("layers/gridded.json", ({ layers }) => {
      const { source } = layers.find((l) => l.id === "sst-mur");
      const grid = { origin: [-180, 90], extent: [-180, -90, 180, 90], levels: 8, zoomOffset: 0 };
      Object.assign(source, { projection: "EPSG:4326", tileSize: 512, grid, maxZoom: 7 });
    });
    const better = await validate({ configDir });
    expect(better.errors).toEqual([]);
    expect(better.advice.join("\n")).not.toContain("sst-mur:");
    await edit("app.json", (app) => (app.map = { projection: "EPSG:32633" }));
    expect((await validate({ configDir })).errors.join()).toContain(
      "app.json/map/projection: must be equal to one",
    );
  });

  it("the command says what is wrong and fails, also when it is started through a link", async () => {
    const link = path.join(dir, "map-portal-check-config");
    await symlink(path.resolve("scripts/check-config.mjs"), link);
    const run = (...args) =>
      spawnSync(process.execPath, [link, "--config", configDir, ...args], { encoding: "utf8" });
    expect(run()).toMatchObject({ status: 0, stdout: "Config OK: 12 files\n" });
    await edit("app.json", (app) => (app.defaultBasemap = "nowhere"));
    const wrong = run();
    expect(wrong.status).toBe(1);
    expect(wrong.stderr).toContain('defaultBasemap "nowhere" not in basemaps');
    expect(run("--layer", "nowhere.json")).toMatchObject({ status: 1, stdout: "" });
    expect(run("--layers", "x").stderr).toContain("Config not checked: Unknown option '--layers'");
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
    // src/core/look.ts works out shades that can be read, also for a yellow in the light theme.
    for (const accent of ["#ff9f45", "#ffe000", "#050510", "#fdf6e3", "#808080"])
      expect(await errorsWith({ accent: { light: accent, dark: accent } })).toBe("");
    expect(await errorsWith({ tint: { light: "#FDFBF8", dark: "#181410" } })).toBe("");
    // The limits themselves: e2e/visual/contrast.spec.ts measures these two.
    expect(await errorsWith({ tint: { light: "#f8f8f8", dark: "#181818" } })).toBe("");
  });
  it("may not be a tint that is too dark for the light theme, or too light for the dark one", async () => {
    const [light, dark] = [
      await errorsWith({ tint: { light: "#fff7ff" } }),
      await errorsWith({ tint: { dark: "#190000" } }),
    ];
    expect(light).toContain("app.json/ui/look/tint/light");
    expect(dark).toContain("app.json/ui/look/tint/dark");
    for (const message of [light, dark])
      expect(message).toMatch(/so that text can be read on it over any map/);
  });
  it("must be a colour that the shades can be worked out from", async () => {
    expect(await errorsWith({ accent: { light: "orange" } })).toContain("six digits");
  });
});
