// For tests of layers that draw features from data they load: a whole portal with one such layer, called "Data", beside
// a layer that answers at once. The test decides what the data service says.
import OlFeature from "ol/Feature";
import { Point } from "ol/geom";
import VectorLayer from "ol/layer/Vector";
import { fromLonLat, get as projection } from "ol/proj";
import VectorSource from "ol/source/Vector";
import { afterEach, beforeAll, beforeEach, expect, vi } from "vitest";
import userdata from "../../public/config/userdata.json";
import {
  createLayerData,
  standardSources,
  startPortal,
  whyNoAnswer,
  type Feature,
  type LayerConfig,
  type LonLat,
  type Portal,
} from "../index";
import { userDataTools } from "../map/userData";
import type { MpPointPopup } from "../ui/tools/mp-point-popup";
import { pinsFeature } from "./pinsFeature";

export const HERE: LonLat = [10, 20];
export const ELSEWHERE: LonLat = [-120, -40];
/** What a test counts on; without it the test stops here. */
function must<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error("the test portal lacks a part");
  return value;
}
const MERCATOR = must(projection("EPSG:3857"));
export const WORLD = MERCATOR.getExtent();
export const CORS = "https://data.test";

export const esri = ([lon, lat]: LonLat, over: object = {}) => {
  const [x, y] = fromLonLat([lon, lat]);
  const features = [{ attributes: { OBJECTID: 1, name: "Alpha" }, geometry: { x, y } }];
  return Response.json({
    geometryType: "esriGeometryPoint",
    spatialReference: { wkid: 3857 },
    features,
    ...over,
  });
};
export const kml = ([lon, lat]: LonLat) =>
  new Response(
    `<kml xmlns="http://www.opengis.net/kml/2.2"><Document><Placemark><name>Alpha</name><Point>` +
      `<coordinates>${lon},${lat}</coordinates></Point></Placemark></Document></kml>`,
  );
export const geojson = (coordinates: LonLat, over: object = {}) =>
  Response.json({
    type: "FeatureCollection",
    features: [{ type: "Feature", properties: { name: "Alpha" }, geometry: { type: "Point", coordinates } }],
    ...over,
  });

/** Source types of a portal's own, written against the public entry. All but one say whether their data is there. */
const own: Feature = {
  id: "own",
  setup(api) {
    const style = { "circle-radius": 5, "circle-fill-color": "#ff0000" };
    const read = async (source: VectorSource) => {
      const res = await fetch(`${CORS}/own.json`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const { features } = (await res.json()) as { features: { geometry: { coordinates: LonLat } }[] };
      for (const { geometry } of features)
        source.addFeature(
          new OlFeature({ name: "Alpha", geometry: new Point(fromLonLat(geometry.coordinates)) }),
        );
    };
    api.source("own", () => {
      const source = new VectorSource();
      const data = createLayerData();
      const all = data.load();
      read(source).then(all.done, (e: unknown) => all.failed(whyNoAnswer(e)));
      const { dataAt, dispose } = data;
      return { layer: new VectorLayer({ source, style }), update() {}, dataAt, dispose };
    });
    // The shortest way: a promise that is kept.
    api.source("own-promise", () => {
      const source = new VectorSource();
      const loaded = read(source);
      loaded.catch(() => {});
      return { layer: new VectorLayer({ source, style }), update() {}, dataAt: () => loaded };
    });
    // As with a source that OpenLayers loads by itself: nobody hears how that went.
    api.source("own-silent", () => {
      const source = new VectorSource();
      read(source).catch(() => {});
      return { layer: new VectorLayer({ source, style }), update() {} };
    });
  },
};

export interface Kind {
  type: string;
  /** Part of the address its data comes from. */
  asks: string;
  source?: object;
  /** What it says when the data cannot be had (HTTP 500). */
  why: string;
  answer(at: LonLat): Response;
}
export const NO_ANSWER = "the service did not answer (HTTP 500)";
const NO_FILE = "The data file of this layer is missing.";
export const KINDS: Kind[] = [
  {
    type: "arcgis-featureserver",
    asks: "/FeatureServer/0/query",
    source: { url: `${CORS}/x/FeatureServer/0` },
    why: NO_ANSWER,
    answer: esri,
  },
  {
    type: "kml",
    asks: "/x.kml",
    source: { url: `${CORS}/x.kml`, format: "kml" },
    why: NO_ANSWER,
    answer: kml,
  },
  {
    type: "snapshot-vector",
    asks: "/x.geojson",
    source: { file: "x.geojson", format: "geojson" },
    why: NO_FILE,
    answer: geojson,
  },
  {
    type: "snapshot-points",
    asks: "/x.json",
    source: { file: "x.json", records: "points" },
    why: NO_FILE,
    answer: ([lon, lat]) => Response.json({ points: [{ id: "1", name: "Alpha", lon, lat }] }),
  },
  { type: "own", asks: "/own.json", why: NO_ANSWER, answer: geojson },
  { type: "own-promise", asks: "/own.json", why: NO_ANSWER, answer: geojson },
  {
    type: "user",
    asks: "/Mine/FeatureServer/0/query",
    why: NO_ANSWER,
    answer: geojson,
  },
];

export const kindOf = (type: string) => must(KINDS.find((k) => k.type === type));

export const layer = (id: string, source: object, over: object = {}): LayerConfig =>
  ({
    id,
    title: id,
    group: "g",
    kind: "overlay",
    status: "active",
    attribution: "Test",
    source,
    ...over,
  }) as unknown as LayerConfig;

function site(layers: LayerConfig[], app: object): Record<string, unknown> {
  return {
    "app.json": {
      title: "One",
      shortTitle: "One",
      description: "",
      about: "",
      view: { center: [0, 0], zoom: 2, minZoom: 1, maxZoom: 9 },
      defaultBasemap: "none",
      defaultDaysBack: 1,
      featuredLayers: [],
      basemaps: [],
      hosts: { "data.test": { cors: true } },
      layerFiles: ["layers.json"],
      modules: {},
      snapshotsPath: "snapshots/",
      userDataFile: "userdata.json",
      ui: { featurePopup: { queryWaitMs: 1 } },
      links: [],
      ...app,
    },
    "layertree.json": { groups: [{ id: "g", title: "Group", layers: layers.map((l) => l.id) }] },
    "palettes.json": { palettes: [] },
    "layers.json": { layers },
    "userdata.json": userdata,
  };
}

export let portals: Portal[];
let files: Record<string, unknown>;
/** The data service: what `data` gives for each address, asked anew for every request. */
export const service: { data: (url: string) => Response | Promise<Response> } = {
  data: () => new Response("", { status: 404 }),
};

beforeAll(async () => {
  await import("../map/sources/vectorParse"); // loaded on demand; a slow first import is not what is tested
});
beforeEach(() => {
  portals = [];
  vi.stubGlobal("fetch", async (input: string | URL) => {
    const url = String(input);
    const file = /\/config\/([\w.]+)$/.exec(url)?.[1];
    if (file) return file in files ? Response.json(files[file]) : new Response("", { status: 404 });
    if (/\/snapshots\/(latest|coverage|index)\.json$/.test(url)) return new Response("", { status: 404 });
    return service.data(url);
  });
  window.history.replaceState(null, "", "/");
});
afterEach(() => {
  portals.forEach((p) => p.dispose());
  document.body.replaceChildren();
  localStorage.clear();
  vi.unstubAllGlobals();
});

const BESIDE = layer("Beside", { type: "pins", pins: [{ at: HERE, value: 7 }] });

export async function start(layers: LayerConfig[], app: object = {}) {
  files = site([...layers, BESIDE], app);
  const mount = document.createElement("div");
  document.body.append(mount);
  const search = [...layers, BESIDE].map((l) => `l=${l.id}`).join("&");
  window.history.replaceState(null, "", `/?${search}`);
  const portal = await startPortal({
    mount,
    configUrl: "https://sites.test/one/config/",
    features: [standardSources(), pinsFeature(), own],
  });
  portals.push(portal);
  const { ctx } = portal;
  await (ctx.shell as unknown as { updateComplete: Promise<unknown> }).updateComplete;
  const popup = must(
    mount.querySelector("mp-app")?.shadowRoot?.querySelector<MpPointPopup>("mp-point-popup"),
  );
  const shown = must(popup.shadowRoot);
  /** Nothing is drawn without a screen: the layers that load by area are asked for one here. */
  const show = (area: number[] = WORLD) => {
    for (const l of ctx.map.map.getAllLayers()) {
      const source = l.getSource();
      if (source instanceof VectorSource) source.loadFeatures(area, 1000, MERCATOR);
    }
  };
  const click = (lonLat: LonLat = HERE) =>
    void popup.open({ lonLat, source: "click", pixel: [1, 1], resolution: 1000 });
  /** The lines and items on show. */
  const text = () => {
    const parts = shown.querySelectorAll(".popup p, .popup li");
    return [...parts].map((el) => (el.textContent ?? "").replace(/\s+/g, " ").trim()).join(" | ");
  };
  const says = (what: string) => vi.waitFor(() => expect(text()).toContain(what));
  /** The same for a page that came later: the popup stays on the page it opened with, so step back to the first. */
  const finds = (what: string) =>
    vi.waitFor(async () => {
      shown.querySelector<HTMLElement>('[aria-label="Previous item"]')?.click();
      await popup.updateComplete;
      expect(text()).toContain(what);
    });
  return { ctx, popup, show, click, text, says, finds };
}

/** A portal with one layer of the kind, called "Data", beside the one that answers. */
export async function startKind({ type, source }: Kind, over: object = {}, area = WORLD, app: object = {}) {
  const popup = { title: ["{name}"] };
  const layers = type === "user" ? [] : [layer("Data", { type, ...source }, { popup, ...over })];
  const portal = await start(layers, app);
  if (type === "user")
    must(userDataTools(portal.ctx.map)).data.add({
      title: "Data",
      kind: "arcgis-features",
      url: `${CORS}/Mine/FeatureServer`,
      layerId: 0,
    });
  portal.show(area);
  return portal;
}

/** An answer that comes when the test says so. */
export function held() {
  let give!: (r: Response) => void;
  service.data = () => new Promise((r) => (give = r));
  return (r: Response) => give(r);
}
/** Everything that was on its way has arrived and is on the map. */
export const settle = () => new Promise((r) => setTimeout(r, 30));
