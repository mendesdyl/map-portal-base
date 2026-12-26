// Validates a config folder: every JSON file against its schema (matched through its "$schema"), then the cross-file
// rules: unique layer ids, tree ids exist, defaults resolve. The command is check-config.mjs.
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Ajv from "ajv/dist/2020.js";
import addFormats from "ajv-formats";

const schemaDir = fileURLToPath(new URL("../schemas", import.meta.url));

/** The base's own source types that are repainted (their `traits` in src/features/standardSources.ts). */
const REPAINTED_TYPES = new Set(["gibs-wmts"]);

async function walk(dir) {
  const out = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...(await walk(p)));
    else if (e.name.endsWith(".json")) out.push(p);
  }
  return out;
}

const LAYERS_SCHEMA = "layers.schema.json";
const APP_SCHEMA = "app.schema.json";
/** Set to true in a source type's schema when the portal paints its pixels, so its host must allow CORS. */
const REPAINTED = "x-repainted";

/**
 * The layers schema with one more source type: `name` is the schema of a source whose `properties.type.const`
 * is the type. It may point at the base's own definitions: { "$ref": "layers.schema.json#/$defs/url" }.
 */
export function withSource(layers, name, schema) {
  const type = schema.properties?.type?.const;
  if (typeof type !== "string") throw new Error(`${name}: properties.type.const must name the source type`);
  const out = structuredClone(layers);
  const { source } = out.$defs;
  if (source.properties.type.enum.includes(type)) throw new Error(`${name}: "${type}" already has a schema`);
  source.properties.type.enum.push(type);
  source.allOf.push({ if: { properties: { type: { const: type } } }, then: { $ref: name } });
  return out;
}

/**
 * One of the base's schemas with more fields: `name` is an object schema whose `properties`, and what it says about
 * them in `required`, are added to `target` (a part of `schema`). A field that the base has already stays the base's.
 */
export function withFields(schema, name, addition, target = (s) => s) {
  const fields = Object.keys(addition.properties ?? {});
  if (!fields.length) throw new Error(`${name}: properties must name the fields to add`);
  const out = structuredClone(schema);
  const to = target(out);
  for (const field of fields) {
    if (field in to.properties) throw new Error(`${name}: "${field}" is a field of the base already`);
    to.properties[field] = { $ref: `${name}#/properties/${field}` };
  }
  to.required = [...(to.required ?? []), ...(addition.required ?? [])];
  return out;
}

/**
 * @param {{ configDir: string, sources?: string[], readers?: string[], layerFields?: string[], appFields?: string[],
 *   schemas?: string[] }} options what a portal adds. All but `readers`, the names of live readers, are schema files:
 *   `sources` see withSource, `layerFields` (of every layer) and `appFields` (of app.json) see withFields, and
 *   `schemas` for config files of its own
 * @returns `errors`, and `advice` about what works but could look better
 */
export async function validate({
  configDir,
  sources = [],
  readers = [],
  layerFields = [],
  appFields = [],
  schemas: own = [],
}) {
  const errors = [];
  const ajv = new Ajv({ allErrors: true, strict: true, allowUnionTypes: true, verbose: true });
  addFormats(ajv);
  ajv.addKeyword({ keyword: REPAINTED, schemaType: "boolean" });
  const schemas = new Map();
  for (const f of await readdir(schemaDir))
    if (f.endsWith(".schema.json"))
      schemas.set(f, JSON.parse(await readFile(path.join(schemaDir, f), "utf8")));
  const repainted = new Set(REPAINTED_TYPES);
  /** Reads a schema of the portal's own, and lets `change` put it into one of the base's. */
  const add = async (file, into, change) => {
    const name = path.basename(file);
    if (schemas.has(name)) throw new Error(`${file}: there is a schema called ${name} already`);
    const schema = JSON.parse(await readFile(file, "utf8"));
    if (into) schemas.set(into, change(schemas.get(into), name, schema));
    schemas.set(name, schema);
    return schema;
  };
  for (const file of sources) {
    const schema = await add(file, LAYERS_SCHEMA, withSource);
    if (schema[REPAINTED]) repainted.add(schema.properties.type.const);
  }
  for (const file of layerFields)
    await add(file, LAYERS_SCHEMA, (layers, name, schema) =>
      withFields(layers, name, schema, (s) => s.$defs.layer),
    );
  for (const file of appFields) await add(file, APP_SCHEMA, withFields);
  for (const file of own) await add(file);
  for (const [name, schema] of schemas) ajv.addSchema(schema, name);
  const docs = new Map();
  for (const file of await walk(configDir)) {
    const rel = path.relative(configDir, file);
    let doc;
    try {
      doc = JSON.parse(await readFile(file, "utf8"));
    } catch (e) {
      errors.push(`${rel}: invalid JSON (${e.message})`);
      continue;
    }
    docs.set(rel, doc);
    const schemaRef = doc.$schema ? path.basename(doc.$schema) : null;
    if (!schemaRef) {
      errors.push(`${rel}: missing "$schema"`);
      continue;
    }
    const check = ajv.getSchema(schemaRef);
    if (!check) errors.push(`${rel}: there is no schema called ${schemaRef}`);
    else if (!check(doc)) {
      for (const e of check.errors) errors.push(`${rel}${e.instancePath}: ${sayWhy(e)}`);
    }
  }
  errors.push(...crossChecks(docs, repainted, readers));
  return {
    errors,
    advice: docs.has("app.json") ? projectionAdvice(docs.get("app.json"), docs) : [],
    files: docs.size,
  };
}

/** What is wrong, and for a text of the wrong form what the schema says about it: a pattern alone tells nobody why. */
function sayWhy({ keyword, message, params, parentSchema }) {
  const why = keyword === "pattern" && parentSchema?.description;
  return `${message}${params ? ` ${JSON.stringify(params)}` : ""}${why ? `. ${why}` : ""}`;
}

/** Rules a JSON Schema can't express: references between files. */
export function crossChecks(docs, repainted = REPAINTED_TYPES, readers = []) {
  const errors = [];
  const app = docs.get("app.json");
  if (!app) return ["app.json: missing"];
  const ids = new Map();
  for (const f of app.layerFiles ?? []) {
    const doc = docs.get(f);
    if (!doc) {
      errors.push(`app.json layerFiles: ${f} not found`);
      continue;
    }
    for (const l of doc.layers ?? []) {
      if (ids.has(l.id)) errors.push(`${f}: duplicate layer id "${l.id}" (also in ${ids.get(l.id)})`);
      ids.set(l.id, f);
    }
  }
  const legacy = new Map();
  for (const f of app.layerFiles ?? []) {
    for (const l of docs.get(f)?.layers ?? []) {
      if (!l.legacyId) continue;
      if (legacy.has(l.legacyId)) errors.push(`${f}: duplicate legacyId "${l.legacyId}"`);
      legacy.set(l.legacyId, l.id);
    }
  }
  if (!app.basemaps?.some((b) => b.id === app.defaultBasemap))
    errors.push(`app.json: defaultBasemap "${app.defaultBasemap}" not in basemaps`);
  for (const id of app.featuredLayers ?? [])
    if (!ids.has(id)) errors.push(`app.json featuredLayers: unknown layer "${id}"`);
  const tree = docs.get("layertree.json");
  const walkTree = (nodes, trail) => {
    for (const n of nodes ?? []) {
      for (const id of n.layers ?? [])
        if (!ids.has(id)) errors.push(`layertree.json ${[...trail, n.id].join("/")}: unknown layer "${id}"`);
      walkTree(n.children, [...trail, n.id]);
    }
  };
  walkTree(tree?.groups, []);
  const palettes = new Set((docs.get("palettes.json")?.palettes ?? []).map((p) => p.id));
  if (palettes.size) {
    for (const f of app.layerFiles ?? []) {
      for (const l of docs.get(f)?.layers ?? []) {
        if (l.style && !palettes.has(l.style.palette))
          errors.push(`${f} ${l.id}: palette "${l.style.palette}" not in palettes.json`);
      }
    }
  }
  const layerSources = new Map();
  for (const f of app.layerFiles ?? [])
    for (const l of docs.get(f)?.layers ?? []) layerSources.set(l.id, l.source);
  errors.push(...toolkitChecks(app, docs.get(app.toolkitFile ?? ""), layerSources));
  errors.push(...userDataChecks(app, docs.get(app.userDataFile ?? "")));
  errors.push(...unitsChecks(app, docs.get(app.unitsFile ?? ""), layerUnits(app, docs)));
  errors.push(...uniqueIdChecks(app.servicesFile, docs.get(app.servicesFile ?? ""), "services", "service"));
  errors.push(...serviceChecks(app, docs, repainted));
  errors.push(...readerChecks(app, docs, readers));
  errors.push(...timeChecks(app, docs));
  errors.push(...gridChecks(app, docs));
  errors.push(...uniqueIdChecks(app.tourFile, docs.get(app.tourFile ?? ""), "steps", "step"));
  errors.push(...uniqueIdChecks(app.noticesFile, docs.get(app.noticesFile ?? ""), "notices", "notice"));
  return errors;
}

/** Every distinct non-empty `style.units` string used by the layer files, with the layer ids that use it. */
function layerUnits(app, docs) {
  /** @type {Map<string, string[]>} */
  const used = new Map();
  for (const f of app.layerFiles ?? [])
    for (const l of docs.get(f)?.layers ?? []) {
      const u = l.style?.units;
      if (typeof u === "string" && u.trim() !== "") used.set(u, [...(used.get(u) ?? []), l.id]);
    }
  return used;
}

/**
 * Units glossary: when layers use any non-empty unit, app.json must name a unitsFile that exists and has an
 * entry (with a name) for every one of them, so a new layer can't silently miss its tooltip.
 * @param {Map<string, string[]>} used unit string -> layer ids
 */
export function unitsChecks(app, doc, used) {
  const errors = [];
  if (app.unitsFile && !doc) return [`app.json unitsFile: ${app.unitsFile} not found`];
  if (used.size === 0) return errors;
  if (!doc) return [`app.json: no unitsFile, but layers use units: ${[...used.keys()].join(", ")}`];
  for (const [u, ids] of used) {
    const name = doc.units?.[u]?.name;
    if (typeof name !== "string" || name.trim() === "")
      errors.push(
        `${app.unitsFile}: no entry for unit "${u}" (used by ${ids.slice(0, 3).join(", ")}${ids.length > 3 ? `, +${ids.length - 3}` : ""})`,
      );
  }
  return errors;
}

/**
 * Service references resolve, and every replacement source we repaint pixel by pixel sits on a host marked
 * CORS-enabled (the browser refuses to give us the pixels otherwise).
 */
export function serviceChecks(app, docs, repainted = REPAINTED_TYPES) {
  const errors = [];
  const services = docs.get(app.servicesFile ?? "")?.services ?? [];
  const known = new Set(services.map((s) => s.id));
  for (const s of services) {
    if (s.key?.in === "query" && !s.key.name)
      errors.push(`${app.servicesFile} ${s.id}: key.in "query" needs key.name (the parameter)`);
    try {
      if (s.key?.pattern) new RegExp(s.key.pattern);
    } catch {
      errors.push(`${app.servicesFile} ${s.id}: key.pattern is not a valid regular expression`);
    }
  }
  const need = (where, id) => {
    if (id && !known.has(id)) errors.push(`${where}: unknown service "${id}"`);
  };
  for (const [host, h] of Object.entries(app.hosts ?? {})) need(`app.json hosts.${host}`, h.service);
  const corsCheck = (where, source) => {
    if (!repainted.has(source?.type)) return;
    for (const field of ["url", "colormap"]) {
      const url = source[field];
      // Reads an address as isCorsHost does: a path on the site itself is always readable.
      if (!url || /^\.{0,2}\/(?!\/)/.test(url)) continue;
      const full = url.replace(/^\/\//, "https://");
      if (!URL.canParse(full)) {
        errors.push(
          `${where}: source.${field}: "${url}" is not a full address (https://…) or a path that starts with "/" or "./"`,
        );
        continue;
      }
      const { host } = new URL(full);
      if (app.hosts?.[host]?.cors !== true) errors.push(`${where}: host "${host}" is not marked cors: true`);
    }
  };
  for (const f of app.layerFiles ?? [])
    for (const l of docs.get(f)?.layers ?? []) {
      need(`${f} ${l.id}`, l.service);
      corsCheck(`${f} ${l.id}`, l.source);
      (l.fallbacks ?? []).forEach((fb, i) => {
        need(`${f} ${l.id} fallbacks[${i}]`, fb.service);
        corsCheck(`${f} ${l.id} fallbacks[${i}]`, fb.source);
        if (fb.start && fb.end && fb.start > fb.end)
          errors.push(`${f} ${l.id} fallbacks[${i}]: start is after end`);
      });
    }
  return errors;
}

/** The time tokens that the portal fills in: the same lists as in src/time/template.ts, which a test compares. */
export const DATE_TOKENS = ["YYYYMMDD", "YYYY", "MM", "DD", "DOY", "JJJ", "HH", "mm"];
export const WINDOW_TOKENS = ["start", "end", "days", "minutes"];
const TIME_TOKENS = [...DATE_TOKENS.flatMap((t) => [t, `start:${t}`, `end:${t}`]), ...WINDOW_TOKENS];
const TILE_TOKENS = ["z", "x", "y", "-y"];
const EXTENT_TOKENS = ["west", "south", "east", "north"];

/** The base's own source types whose address the portal fills in. A feature reads the address of its own type. */
const ADDRESS_TYPES = new Set(["gibs-wmts", "xyz-time", "kml", "arcgis-image"]);
/** Those that only ask for a window when their address says where. */
const WINDOW_IN_ADDRESS = new Set(["gibs-wmts", "xyz-time", "kml"]);

/**
 * Time in config: every token is one that the portal fills in, and a window that a layer declares is one that it
 * can show.
 */
export function timeChecks(app, docs) {
  const errors = [];
  const tokens = (where, text, known) => {
    for (const [token, name] of (text ?? "").matchAll(/\{([^{}]*)\}/g))
      if (!known.includes(name)) errors.push(`${where}: unknown token ${token}`);
  };
  for (const b of app.basemaps ?? [])
    for (const field of ["url", "labelsUrl"])
      tokens(`app.json basemap ${b.id}: ${field}`, b[field], ["date", ...TILE_TOKENS]);

  const windowCheck = (where, source) => {
    const { step = "", window } = source.time ?? {};
    if (!window) return;
    for (const unit of ["day", "minute"]) {
      const { min, max } = window[unit] ?? {};
      if (min > max) errors.push(`${where}: time.window.${unit}: min ${min} is more than max ${max}`);
    }
    const subDaily = /^PT/.test(step);
    if (subDaily && !window.minute)
      errors.push(
        `${where}: time.window: the step ${step} is shorter than a day, so say which minutes it takes`,
      );
    if (!subDaily && window.minute)
      errors.push(`${where}: time.window.minute: needs a step shorter than a day, not ${step}`);
    if (WINDOW_IN_ADDRESS.has(source.type) && !/\{(start(:\w+)?|days|minutes)\}/.test(source.url))
      errors.push(
        `${where}: source.url: the layer takes a window, but its address has no {start}, {days} or {minutes}`,
      );
  };
  const sourceCheck = (where, source) => {
    if (!source) return;
    if (ADDRESS_TYPES.has(source.type))
      for (const field of ["url", "todayUrl"])
        tokens(`${where}: source.${field}`, source[field], [...TIME_TOKENS, ...TILE_TOKENS, "key"]);
    windowCheck(where, source);
  };
  for (const f of app.layerFiles ?? [])
    for (const l of docs.get(f)?.layers ?? []) {
      sourceCheck(`${f} ${l.id}`, l.source);
      (l.fallbacks ?? []).forEach((fb, i) => sourceCheck(`${f} ${l.id} fallbacks[${i}]`, fb.source));
      for (const d of l.downloads ?? [])
        for (const field of ["url", "filename"])
          tokens(`${f} ${l.id} downloads.${d.id}: ${field}`, d[field], [...TIME_TOKENS, ...EXTENT_TOKENS]);
    }
  return errors;
}

/** The world of each projection, [left, bottom, right, top], as in src/core/projection.ts, which a test compares. */
export const WORLDS = {
  "EPSG:3857": [-20037508.342789244, -20037508.342789244, 20037508.342789244, 20037508.342789244],
  "EPSG:4326": [-180, -90, 180, 90],
};
const UNITS = { "EPSG:3857": "metres", "EPSG:4326": "degrees" };
/** What tiles are cut in when their source does not say. */
const USUAL = "EPSG:3857";

/** Everything in the config that is made of tiles: where it stands, what cuts them, and what to call the maxZoom. */
function* tiled(app, docs) {
  for (const b of app.basemaps ?? [])
    yield { where: `app.json basemap ${b.id}`, tiles: b, levels: b.maxZoom };
  for (const f of app.layerFiles ?? [])
    for (const l of docs.get(f)?.layers ?? []) {
      const sources = [
        ["", l.source],
        ...(l.fallbacks ?? []).map((fb, i) => [` fallbacks[${i}]`, fb.source]),
      ];
      for (const [at, source] of sources) {
        const { type, tiled: cached, maxZoom } = source ?? {};
        if (type === "gibs-wmts") yield { where: `${f} ${l.id}${at}`, tiles: source, levels: maxZoom };
        else if (type === "xyz-time" || (type === "arcgis-mapserver" && cached) || source?.projection)
          yield { where: `${f} ${l.id}${at}`, tiles: source };
      }
    }
}

/** Tile grids that cannot be: in the units of another projection, counted from the wrong corner, or without tiles. */
export function gridChecks(app, docs) {
  const errors = [];
  for (const { where, tiles, levels } of tiled(app, docs)) {
    const { projection = USUAL, tileSize = 256, grid } = tiles;
    const world = WORLDS[projection];
    if (!grid?.extent || !grid.origin || !world) continue;
    const wrong = (text) => errors.push(`${where}: grid.${text}`);
    const [left, bottom, right, top] = grid.extent;
    const [width, height] = [world[2] - world[0], world[3] - world[1]];
    if (!(left < right && bottom < top)) {
      wrong("extent: goes from left to right and from bottom to top: [left, bottom, right, top]");
      continue;
    }
    // A grid may reach over the edge, to be a whole number of tiles. By more than a world it is something else.
    const outside =
      left < world[0] - width ||
      right > world[2] + width ||
      bottom < world[1] - height ||
      top > world[3] + height;
    const tiny = grid.extent.every((v) => Math.abs(v) <= width / 1e5);
    if (outside || tiny) {
      wrong(`extent: [${grid.extent}] is not in ${UNITS[projection]}, the units of ${projection}`);
      continue;
    }
    const slack = width / 1e6;
    if (grid.origin[0] > left + slack || grid.origin[1] < top - slack)
      wrong(`origin: [${grid.origin}] is not the top left corner of the extent, or beyond it`);
    if (grid.resolution) {
      const columns = (right - left) / (grid.resolution * tileSize);
      if (columns > 1e4 || columns < 1e-4)
        wrong(
          `resolution: ${grid.resolution} is not in ${UNITS[projection]} per pixel, the units of ${projection}`,
        );
    }
    if (levels !== undefined && grid.levels - 1 !== levels)
      wrong(`levels: ${grid.levels} levels go from 0 to ${grid.levels - 1}, but maxZoom is ${levels}`);
  }
  return errors;
}

/** What draws, but would look better otherwise: tiles in another projection than the map's. */
export function projectionAdvice(app, docs) {
  const map = app.map?.projection ?? USUAL;
  const advice = [];
  for (const { where, tiles } of tiled(app, docs)) {
    const own = tiles.projection ?? USUAL;
    if (own !== map)
      advice.push(
        `${where}: its tiles are in ${own} and the map is drawn in ${map}, so the browser redraws them: ` +
          "text and small dots go soft",
      );
  }
  return advice;
}

/** Every reader that a layer names in `popup.live.parser` is one of `readers`, which the portal's features bring. */
export function readerChecks(app, docs, readers) {
  const errors = [];
  for (const f of app.layerFiles ?? [])
    for (const l of docs.get(f)?.layers ?? []) {
      const name = l.popup?.live?.parser;
      if (name && !readers.includes(name))
        errors.push(
          `${f} ${l.id}: popup.live.parser: no reader "${name}" (known: ${readers.join(", ") || "none"}). ` +
            "Add --reader for one that a feature brings",
        );
    }
  return errors;
}

/** A config file named by app.json exists and its list has unique ids (tour steps, notices). */
export function uniqueIdChecks(file, doc, key, noun) {
  if (!file) return [];
  if (!doc) return [`app.json: ${file} not found`];
  const seen = new Set();
  const errors = [];
  for (const x of doc[key] ?? []) {
    if (seen.has(x.id)) errors.push(`${file}: duplicate ${noun} id "${x.id}"`);
    seen.add(x.id);
  }
  return errors;
}

/** My data options: the file exists, ids are unique, the defaults resolve, the size range is sane. */
export function userDataChecks(app, ud) {
  const errors = [];
  if (app.userDataFile && !ud) return [`app.json userDataFile: ${app.userDataFile} not found`];
  if (!ud) return errors;
  const f = app.userDataFile;
  for (const key of ["icons", "colors"]) {
    const seen = new Set();
    for (const x of ud[key] ?? []) {
      if (seen.has(x.id)) errors.push(`${f}: duplicate ${key} id "${x.id}"`);
      seen.add(x.id);
    }
  }
  const m = ud.marker ?? {};
  if (!(ud.icons ?? []).some((i) => i.id === m.defaultIcon))
    errors.push(`${f}: marker.defaultIcon "${m.defaultIcon}" not in icons`);
  for (const k of ["defaultColor", "lineColor"])
    if (!(ud.colors ?? []).some((c) => c.id === m[k]))
      errors.push(`${f}: marker.${k} "${m[k]}" not in colors`);
  if (!(m.minSize <= m.defaultSize && m.defaultSize <= m.maxSize))
    errors.push(`${f}: marker sizes must satisfy minSize <= defaultSize <= maxSize`);
  return errors;
}

/**
 * Toolkit modules: the file app.json names exists, module ids are unique and every layer a module names exists.
 * @param {Map<string, { type: string }>} layerSources layer id -> source
 */
export function toolkitChecks(app, toolkit, layerSources) {
  const errors = [];
  const file = app.toolkitFile;
  if (file && !toolkit) {
    errors.push(`app.json toolkitFile: ${file} not found`);
    return errors;
  }
  if (!toolkit) return errors;
  const seen = new Set();
  for (const m of toolkit.modules ?? []) {
    const where = `${file} module "${m.id}"`;
    if (seen.has(m.id)) errors.push(`${file}: duplicate module id "${m.id}"`);
    seen.add(m.id);
    for (const { layer } of m.layers ?? [])
      if (!layerSources.has(layer)) errors.push(`${where}: unknown layer "${layer}"`);
  }
  return errors;
}
