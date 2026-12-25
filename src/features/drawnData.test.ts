// @vitest-environment happy-dom
// What a click says about a layer that draws features from data it loads: "nothing here" is only true once the data
// is there. Every such type is tried beside a layer that answers at once, in a whole portal.
import OlFeature from "ol/Feature";
import { Point } from "ol/geom";
import VectorLayer from "ol/layer/Vector";
import { fromLonLat, get as projection } from "ol/proj";
import VectorSource from "ol/source/Vector";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import userdata from "../../public/config/userdata.json";
import { pinsFeature } from "../fixtures/pinsFeature";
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

const HERE: LonLat = [10, 20];
const ELSEWHERE: LonLat = [-120, -40];
const WORLD = projection("EPSG:3857")!.getExtent();
const CORS = "https://data.test";

const esri = ([lon, lat]: LonLat, over: object = {}) => {
  const [x, y] = fromLonLat([lon, lat]);
  const features = [{ attributes: { OBJECTID: 1, name: "Alpha" }, geometry: { x, y } }];
  return Response.json({
    geometryType: "esriGeometryPoint",
    spatialReference: { wkid: 3857 },
    features,
    ...over,
  });
};
const kml = ([lon, lat]: LonLat) =>
  new Response(
    `<kml xmlns="http://www.opengis.net/kml/2.2"><Document><Placemark><name>Alpha</name><Point>` +
      `<coordinates>${lon},${lat}</coordinates></Point></Placemark></Document></kml>`,
  );
const geojson = (coordinates: LonLat, over: object = {}) =>
  Response.json({
    type: "FeatureCollection",
    features: [{ type: "Feature", properties: { name: "Alpha" }, geometry: { type: "Point", coordinates } }],
    ...over,
  });

/** Source types of a portal's own, written against the public entry. They say themselves whether their data is there. */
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
  },
};

interface Kind {
  type: string;
  /** Part of the address its data comes from. */
  asks: string;
  source?: object;
  /** What it says when the data cannot be had (HTTP 500). */
  why: string;
  answer(at: LonLat): Response;
}
const NO_ANSWER = "the service did not answer (HTTP 500)";
const NO_FILE = "The data file of this layer is missing.";
const KINDS: Kind[] = [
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

const kindOf = (type: string) => KINDS.find((k) => k.type === type)!;

const layer = (id: string, source: object, over: object = {}): LayerConfig =>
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

let portals: Portal[];
let files: Record<string, unknown>;
/** The data service: what comes for each address, asked anew for every request. */
let data: (url: string) => Response | Promise<Response>;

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
    return data(url);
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

async function start(layers: LayerConfig[], app: object = {}) {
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
  const popup = mount.querySelector("mp-app")!.shadowRoot!.querySelector<MpPointPopup>("mp-point-popup")!;
  /** Nothing is drawn without a screen: the layers that load by area are asked for one here. */
  const show = (area: number[] = WORLD) => {
    for (const l of ctx.map.map.getAllLayers()) {
      const source = l.getSource();
      if (source instanceof VectorSource) source.loadFeatures(area, 1000, projection("EPSG:3857")!);
    }
  };
  const click = (lonLat: LonLat = HERE) =>
    void popup.open({ lonLat, source: "click", pixel: [1, 1], resolution: 1000 });
  /** The lines and items on show. */
  const text = () => {
    const parts = popup.shadowRoot!.querySelectorAll(".popup p, .popup li");
    return [...parts].map((el) => (el.textContent ?? "").replace(/\s+/g, " ").trim()).join(" | ");
  };
  const says = (what: string) => vi.waitFor(() => expect(text()).toContain(what));
  /** The same for a page that came later: the popup stays on the page it opened with, so step back to the first. */
  const finds = (what: string) =>
    vi.waitFor(async () => {
      popup.shadowRoot!.querySelector<HTMLElement>('[aria-label="Previous item"]')?.click();
      await popup.updateComplete;
      expect(text()).toContain(what);
    });
  return { ctx, popup, show, click, text, says, finds };
}

/** A portal with one layer of the kind, called "Data", beside the one that answers. */
async function startKind({ type, source }: Kind, over: object = {}, area = WORLD) {
  const popup = { title: ["{name}"] };
  const portal = await start(type === "user" ? [] : [layer("Data", { type, ...source }, { popup, ...over })]);
  if (type === "user")
    userDataTools(portal.ctx.map)!.data.add({
      title: "Data",
      kind: "arcgis-features",
      url: `${CORS}/Mine/FeatureServer`,
      layerId: 0,
    });
  portal.show(area);
  return portal;
}

/** An answer that comes when the test says so. */
function held() {
  let give!: (r: Response) => void;
  data = () => new Promise((r) => (give = r));
  return (r: Response) => give(r);
}
/** Everything that was on its way has arrived and is on the map. */
const settle = () => new Promise((r) => setTimeout(r, 30));

describe.each(KINDS)("a click on a layer of type $type", (kind) => {
  it("that could not load its data: says why, not that there is nothing", async () => {
    const asked: string[] = [];
    data = (url) => (asked.push(url), new Response("", { status: 500 }));
    const { click, text, says } = await startKind(kind);
    await settle();
    expect(asked.join()).toContain(kind.asks);
    click();
    await says(`Data: ${kind.why}`);
    expect(text()).toContain("Beside 7");
    expect(text()).not.toContain("Nothing here");
  });

  it("that is still loading: is being checked until the data is there, then shows it", async () => {
    const give = held();
    const { click, text, says, finds } = await startKind(kind);
    await settle();
    click();
    await says("Beside 7");
    await settle();
    expect(text()).toContain("Checking Data…");
    expect(text()).not.toContain("Nothing here");
    give(kind.answer(HERE));
    await finds("Alpha");
    expect(text()).not.toMatch(/Checking|Nothing here/);
  });

  it("that is still loading: finds nothing here, or fails, only when that is known", async () => {
    let give = held();
    const first = await startKind(kind);
    await settle();
    first.click();
    await first.says("Checking Data…");
    give(kind.answer(ELSEWHERE));
    await first.says("Nothing here: Data");
    portals.splice(0).forEach((p) => p.dispose());
    localStorage.clear();

    give = held();
    const second = await startKind(kind);
    await settle();
    second.click();
    await second.says("Checking Data…");
    give(new Response("", { status: 500 }));
    await second.says(`Data: ${kind.why}`);
    expect(second.text()).not.toContain("Nothing here");
  });

  it("that has its data: shows what is here, and says when nothing is", async () => {
    data = () => kind.answer(HERE);
    const { popup, click, text, says, finds } = await startKind(kind);
    await settle();
    click();
    await finds("Alpha");
    expect(text()).not.toMatch(/Checking|Nothing here/);
    popup.close(false);
    click([12, 20]);
    await says("Nothing here: Data");
  });
});

describe("an area at a time", () => {
  const [byArea, users] = [kindOf("arcgis-featureserver"), kindOf("user")];
  /** Around `at`, 2,000 km each way. */
  const around = (at: LonLat) => {
    const [x = 0, y = 0] = fromLonLat(at);
    return [x - 2e6, y - 2e6, x + 2e6, y + 2e6];
  };

  it.each([byArea, users])("$type: a place is loading until the area around it is there", async (kind) => {
    data = () => kind.answer(ELSEWHERE);
    const { popup, show, click, text, says } = await startKind(kind, {}, around(ELSEWHERE));
    await settle();
    click(ELSEWHERE);
    await says("Alpha");
    popup.close(false);
    click(HERE); // on the map, but nobody has asked for it yet
    await says("Checking Data…");
    await settle();
    expect(text()).not.toContain("Nothing here");
    show(around(HERE));
    await says("Nothing here: Data");
    // What failed there does not count here, and the other way round.
    data = () => new Response("", { status: 500 });
    show(around([100, 60]));
    await settle();
    click([100, 60]);
    await says(`Data: ${kind.why}`);
    popup.close(false);
    click(HERE);
    await says("Nothing here: Data");
  });

  it.each([
    [byArea, esri(ELSEWHERE, { exceededTransferLimit: true })],
    [users, geojson(ELSEWHERE, { exceededTransferLimit: true })],
    [users, geojson(ELSEWHERE, { properties: { exceededTransferLimit: true } })],
  ])("$type: when only a part came, it does not say that the rest is empty", async (kind, part) => {
    data = () => part;
    const { popup, click, text, says } = await startKind(kind);
    await settle();
    click(HERE);
    await says("Data: only the first 1 features here are shown");
    expect(text()).not.toContain("Nothing here");
    popup.close(false);
    click(ELSEWHERE);
    await says("Alpha");
  });

  it("asks again after a failure, and then the new answer counts", async () => {
    data = () => new Response("", { status: 500 });
    const { popup, show, click, text, says, finds } = await startKind(byArea);
    await settle();
    const give = held();
    show();
    click();
    await says("Checking Data…");
    give(byArea.answer(HERE));
    await finds("Alpha");
    popup.close(false);
    click(ELSEWHERE);
    await says("Nothing here: Data");
    expect(text()).not.toContain("did not answer");
  });
});

describe("while a click waits", () => {
  const kmlKind = kindOf("kml");
  it("a layer that is taken off the map says so", async () => {
    held();
    const { ctx, click, says } = await startKind(kmlKind);
    click();
    await says("Checking Data…");
    ctx.store.update((s) => ({ ...s, layers: s.layers.filter((l) => l.id !== "Data") }));
    await says("Data: it is not on the map");
  });

  it("a user's layer that is removed says so", async () => {
    held();
    const { ctx, click, says } = await startKind(kindOf("user"));
    click();
    await says("Checking Data…");
    userDataTools(ctx.map)!.data.clear();
    await says("Data: it is not on the map");
  });

  it("the answer is that of the service that took over", async () => {
    const give: ((r: Response) => void)[] = [];
    data = () => new Promise((r) => give.push(r));
    const source = { type: "kml", url: `${CORS}/backup.kml`, format: "kml" };
    const { click, text, says, finds } = await startKind(kmlKind, {
      fallbacks: [{ service: "b", product: "p", source }],
    });
    click();
    await says("Checking Data…");
    give[0]!(new Response("", { status: 503 }));
    await vi.waitFor(() => expect(give).toHaveLength(2));
    await settle();
    expect(text()).toContain("Checking Data…");
    give[1]!(kml(HERE));
    await finds("Alpha");
    expect(text()).not.toContain("did not answer");
  });

  it("another date starts to load: the answer is of the date on the map", async () => {
    const give = new Map<string, (r: Response) => void>();
    data = (url) => new Promise((r) => give.set(url.slice(-12, -4), r));
    const dated = { ...kmlKind, source: { url: `${CORS}/{YYYYMMDD}.kml`, format: "kml" } };
    const { ctx, click, says } = await startKind(dated);
    ctx.store.update((s) => ({ ...s, date: "2026-12-10" }));
    click();
    await says("Checking Data…");
    ctx.store.update((s) => ({ ...s, date: "2026-12-09" }));
    give.get("20261210")!(kml(HERE)); // called off
    await settle();
    await says("Checking Data…");
    give.get("20261209")!(new Response("", { status: 404 }));
    await says("Data: no file for 2026-12-09");
  });

  it("a layer that never answers has failed after the time limit", async () => {
    held();
    const { click, says } = await start([layer("Data", { type: "own" }, { popup: { title: ["{name}"] } })], {
      fallback: { failures: 3, timeoutMs: 100 },
    });
    click();
    await says("Data: the service did not answer (nothing within 0.1 s)");
  });
});

describe("a layer that has nothing to load", () => {
  it("because the browser may not read its host: says that", async () => {
    data = () => new Response("", { status: 500 });
    for (const kind of [kindOf("arcgis-featureserver"), kindOf("kml")]) {
      const { url } = kind.source as { url: string };
      const source = { ...kind.source, url: url.replace("data.test", "closed.test") };
      const { click, says } = await startKind({ ...kind, source });
      click();
      await says("Data: The ");
      await says("does not allow browsers to read it");
      portals.splice(0).forEach((p) => p.dispose());
    }
  });

  it("because it could not be drawn at all: says that", async () => {
    const { click, says } = await start([
      layer("Data", { type: "nobody's" }, { popup: { title: ["{name}"] } }),
    ]);
    click();
    await says("Data: it is not on the map");
  });

  it("because it is not drawn at this zoom: is not mentioned", async () => {
    held();
    const { click, text, says } = await startKind(kindOf("arcgis-featureserver"), { minZoom: 5 });
    click();
    await says("Beside 7");
    await settle();
    expect(text()).toBe("Beside 7");
  });
});
