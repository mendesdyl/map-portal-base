// @vitest-environment happy-dom
// Every reader of what a service or a data file sends, against every bad answer that one can get. A reader may say
// that it failed, or that it does not know. It must never say that there is nothing: only a true empty answer does.
// The good answers come in the shapes that services and programs really send, so that none is refused by mistake.
// (What the browser itself reads, pictures and real XML, is in e2e/bad-answers.spec.ts.)
import { strToU8, zipSync } from "fflate";
import { afterEach, describe, expect, it, vi } from "vitest";
import { parseCoopsLatest, parseUsgsIv } from "../../demo/liveReaders";
import type { Answer } from "../core/answer";
import type { AppConfig, LayerConfig, LayerInstance, ServiceDescription } from "../core/types";
import {
  CORS,
  HERE,
  KINDS,
  kindOf,
  portals,
  service,
  settle,
  start,
  startKind,
  WORLD,
} from "../fixtures/dataPortal";
import { mapServerQuery } from "../map/arcgisQuery";
import { ask, type IdentifyProvider, type IdentifyRequest } from "../map/identify";
import { gibsValue } from "../map/serviceValue";
import { snapshotMissing } from "../map/sources/snapshotVector";
import { userDataTools } from "../map/userData";
import { loadCoverage } from "../services/coverage";
import { fetchLive, type LiveReader } from "../services/featureLive";
import { createColormaps } from "../services/gibsColormap";
import { loadLatestDates, noLatestDates } from "../services/latestDates";
import { loadDescription } from "../services/serviceDescription";
import { createSlotIndex } from "../services/slots";
import { createSnapshotClient } from "../services/snapshots";
import { dayWindow } from "../time/window";

/** What the user is told. `unknown`: nothing is claimed, so the portal goes on as if there may be data. */
type Outcome = "something" | "none" | "failed" | "unknown";
/** Text or bytes as they are; anything else is sent as JSON. */
type Body = unknown;

interface Reader {
  name: string;
  /** Asks the service, which answers as the test says, and gives what the user is told. */
  read(): Promise<Outcome>;
  /** Answers with data, and what is said about them when that is not "something". */
  good: Body[];
  saysGood?: Outcome;
  /** Answers that say there is nothing; left out where the service has no such answer. */
  empty?: Body[];
  saysEmpty?: Outcome;
  /** Whole files that do not say whether there is something. */
  unsure?: Body[];
  /** Whole and readable, but not what was asked for. */
  wrong: Body[];
  /** What it says about a bad answer. */
  bad: "failed" | "unknown";
  /** Why a cut-off answer cannot be told from a whole one, where that is so. Then it says "something". */
  cutLooksWhole?: string;
}

const LIMIT_MS = 100;
const DAY = "2026-12-10";
const AT = new Date(`${DAY}T12:00:00Z`);
const text = (body: Body) => (typeof body === "string" ? body : JSON.stringify(body));
const bytesOf = (body: Body): Uint8Array<ArrayBuffer> =>
  new Uint8Array(body instanceof Uint8Array ? body : new TextEncoder().encode(text(body)));
const send = (body: Body, status = 200) => new Response(bytesOf(body), { status });
/** What comes first: the outcome, or the end of our patience: nothing is claimed while it is still on its way. */
const soon = (work: Promise<Outcome>): Promise<Outcome> =>
  Promise.race([work, new Promise<Outcome>((r) => setTimeout(r, 2 * LIMIT_MS, "unknown"))]);
const said = (answer: Answer<unknown>): Outcome => (answer.kind === "ok" ? "something" : answer.kind);

// ---------- What the services send ----------

const KML = (inside: string) =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document>${inside}</Document></kml>\n`;
const place = (inside: string) => `<Placemark><name>Alpha</name>${inside}</Placemark>`;
const POINT = `<Point><coordinates>${HERE.join()}</coordinates></Point>`;
const NAME_ONLY = place("");
const LINK = "<NetworkLink><name>Alpha</name><Link><href>files/more.kml</href></Link></NetworkLink>";
const GOOD_KML = KML(place(POINT));
const NAMESPACE = ` xmlns="http://www.opengis.net/kml/2.2"`;
const kmz = (doc: Body) => zipSync({ "doc.kml": bytesOf(doc) });
const GOOD_KMLS = [
  GOOD_KML,
  GOOD_KML.replace("www.opengis.net/kml/2.2", "earth.google.com/kml/2.0"),
  GOOD_KML.replace("www.opengis.net/kml/2.2", "earth.google.com/kml/2.1"),
  GOOD_KML.replace(NAMESPACE, ""),
  GOOD_KML.replace(/(<\/?)(\w)/g, "$1kml:$2").replace("xmlns=", "xmlns:kml="),
  KML(place(`<gx:drawOrder>1</gx:drawOrder>${POINT}`)), // a prefix that it never declares
  KML(`<!-- ${place(POINT)} -->${place(POINT)}`),
  // The parser of these tests knows no CDATA: that is in the browser's.
  KML(place(`<description>one &lt;Placemark&gt; per site</description>${POINT}`)),
  KML(`<Folder><Folder>${NAME_ONLY}${place(POINT)}</Folder></Folder>`),
  KML(LINK + place(POINT)),
  `\uFEFF${GOOD_KML}`,
  Uint8Array.from(GOOD_KML.replace("UTF-8", "ISO-8859-1").replace("Alpha", "Alph\u00e9"), (c) =>
    c.charCodeAt(0),
  ),
  `<Document${NAMESPACE}>${place(POINT)}</Document>`,
  `<Folder>${place(POINT)}</Folder>`,
  place(POINT),
];
const LOGO = "<ScreenOverlay><Icon><href>logo.png</href></Icon></ScreenOverlay>"; // on the screen, at no place
const EMPTY_KMLS = [
  KML(""),
  KML(LOGO),
  KML("<name>Closed areas</name><Folder></Folder>"),
  KML(NAME_ONLY + NAME_ONLY),
];
const PICTURE = "<GroundOverlay><Icon><href>x.png</href></Icon><LatLonBox/></GroundOverlay>";
/** Whole files with something in them that is not read. */
const NOT_ALL_READ = [
  KML(LINK),
  KML(`<Folder>${LINK}${LINK}</Folder>`),
  KML(NAME_ONLY + PICTURE),
  KML("<PhotoOverlay><name>Alpha</name></PhotoOverlay>"),
];
const GPX = `<?xml version="1.0"?><gpx version="1.1" creator="x"><wpt lat="20" lon="10"><name>Alpha</name></wpt></gpx>`;
const GOOD_KMZS = [
  ...GOOD_KMLS.map(kmz),
  zipSync({ "files/x.png": new Uint8Array(99), "places.kml": strToU8(GOOD_KML) }),
  zipSync({ "a.kml": strToU8(KML("")), "doc.kml": strToU8(GOOD_KML) }),
];
const WRONG_KML = [
  GPX,
  // Places that cannot be read, or that are not there.
  KML(place("<Point><coordinates>here</coordinates></Point>")),
  KML(place("<Point><coordinates></coordinates></Point>")),
  KML(place("<LineString><coordinates/></LineString>")),
  KML(place("<MultiGeometry></MultiGeometry>")),
  KML(place("<MultiGeometry><Point><coordinates>here</coordinates></Point></MultiGeometry>")),
  GOOD_KML.replace("kml/2.2", "kml/9.9"), // not a version that can be read
];
const collection = (features: Body) => ({ type: "FeatureCollection", features });
const SPOT = { type: "Point", coordinates: HERE };
const ALPHA = { type: "Feature", properties: { name: "Alpha" }, geometry: SPOT };
const NO_PLACE = { ...ALPHA, geometry: null }; // RFC 7946, 3.2
const GOOD_GEOJSONS = [
  collection([ALPHA]),
  collection([
    NO_PLACE,
    ALPHA,
    { ...ALPHA, id: 7, properties: null, geometry: { ...SPOT, coordinates: [50, 50, 0] } },
  ]),
  { ...collection([ALPHA]), crs: { type: "name", properties: { name: "urn:ogc:def:crs:OGC:1.3:CRS84" } } },
  ALPHA,
  SPOT,
  `\uFEFF${JSON.stringify(collection([ALPHA]), null, 2)}\n`,
];
const EMPTY_GEOJSONS = [collection([]), collection([NO_PLACE, NO_PLACE]), NO_PLACE];
const WRONG_LISTS = [{}, [], null, "text", 7, { features: null }, { features: {} }, { features: "none" }];
const WRONG_GEOJSON = [
  ...WRONG_LISTS,
  collection({}),
  collection(undefined),
  collection([{}]),
  collection([null]),
  collection([{ type: "Feature", properties: { name: "Alpha" } }]),
  collection([{ type: "Feature", properties: {}, geometry: { type: "Blob", coordinates: HERE } }]),
];
const esriList = (features: Body) => ({
  geometryType: "esriGeometryPoint",
  spatialReference: { wkid: 3857 },
  features,
});
const ESRI_ALPHA = { attributes: { name: "Alpha" }, geometry: { x: 1113194.9, y: 2273030.9 } };
const WRONG_ESRI = [
  ...WRONG_LISTS,
  esriList([{}]),
  esriList([null]),
  esriList([{ attributes: { name: "Alpha" } }]),
  { status: "error", messages: ["Requested operation is not supported by this service."], code: 400 },
];

// ---------- Layers that draw what they load: what the popup says ----------

const drawn = (name: string, type: string, over: object, answers: Partial<Reader>): Reader => ({
  name: `layer: ${name}`,
  bad: "failed",
  good: GOOD_KMLS,
  empty: EMPTY_KMLS,
  unsure: NOT_ALL_READ,
  wrong: WRONG_KML,
  ...answers,
  async read() {
    const app = { fallback: { failures: 3, timeoutMs: LIMIT_MS } };
    const { ctx, click, text: shown } = await startKind({ ...kindOf(type), ...over }, {}, WORLD, app);
    await settle();
    click();
    await vi.waitFor(() => expect(shown()).toMatch(/Beside|Data/));
    await vi.waitFor(() => expect(shown()).not.toContain("Checking"));
    const outcome = /Nothing here: Data/.test(shown())
      ? "none"
      : /Data: /.test(shown())
        ? "failed"
        : (await pages()).endsWith("of 2")
          ? "something"
          : "unknown";
    // A failure is on the page before anybody clicks, too.
    const messages = ctx.status.list().map(({ level }) => level);
    if (outcome === "failed" && (!messages.includes("error") || messages.includes("busy")))
      throw new Error("no message about it");
    // Nothing is drawn, and somebody has to say why.
    if (outcome === "unknown" && !messages.includes("info")) throw new Error("no message about it");
    if (outcome !== "failed" && messages.includes("error")) throw new Error("a message about an error");
    return outcome;
  },
});
const pages = async () =>
  document
    .querySelector("mp-app")
    ?.shadowRoot?.querySelector("mp-point-popup")
    ?.shadowRoot?.querySelector(".count")?.textContent ?? "";

const FILE = (format: string) => ({ source: { file: `x.${format}`, format } });
const LAYERS: Reader[] = [
  drawn("KML", "kml", {}, {}),
  drawn(
    "KMZ",
    "kml",
    { source: { url: `${CORS}/x.kmz`, format: "kmz" } },
    {
      good: GOOD_KMZS,
      empty: EMPTY_KMLS.map(kmz),
      // The usual file of this kind points to another one in the archive.
      unsure: [zipSync({ "doc.kml": strToU8(KML(LINK)), "files/more.kml": strToU8(GOOD_KML) })],
      wrong: [...WRONG_KML.map(kmz), zipSync({ "readme.txt": strToU8("Alpha") })],
    },
  ),
  drawn(
    "arcgis-featureserver",
    "arcgis-featureserver",
    {},
    {
      good: [
        esriList([ESRI_ALPHA]),
        esriList([{ attributes: { name: "Beta" } }, ESRI_ALPHA]),
        { objectIdFieldName: "OBJECTID", fields: [], ...esriList([ESRI_ALPHA]) },
      ],
      empty: [esriList([]), { objectIdFieldName: "OBJECTID", fields: [], ...esriList([]) }],
      unsure: [],
      wrong: WRONG_ESRI,
    },
  ),
  drawn("snapshot-vector, KML", "snapshot-vector", FILE("kml"), {}),
  drawn("snapshot-vector, GeoJSON", "snapshot-vector", FILE("geojson"), {
    good: GOOD_GEOJSONS,
    empty: EMPTY_GEOJSONS,
    unsure: [],
    wrong: WRONG_GEOJSON,
  }),
  drawn(
    "snapshot-points",
    "snapshot-points",
    {},
    {
      good: [
        { points: [{ id: "1", name: "Alpha", lon: HERE[0], lat: HERE[1] }] },
        { generated: DAY, points: [{ name: "Beta" }, { name: "Alpha", lon: HERE[0], lat: HERE[1] }] },
      ],
      empty: [{ points: [] }, { generated: DAY, points: [] }],
      unsure: [],
      wrong: [
        ...[{}, [], null, "text", 7, { points: null }, { points: {} }, { points: "none" }],
        { points: [{ id: "1", lon: "10", lat: "20" }] },
        { points: [null] },
      ],
    },
  ),
  drawn(
    "the user's own service",
    "user",
    {},
    {
      good: GOOD_GEOJSONS,
      empty: EMPTY_GEOJSONS,
      unsure: [],
      wrong: WRONG_GEOJSON,
    },
  ),
];

// ---------- The user's own files, from a link: what the panel says ----------

const file = (
  format: string,
  answers: Pick<Reader, "good" | "empty" | "wrong"> & Partial<Reader>,
): Reader => ({
  name: `the user's file: ${format}`,
  bad: "failed",
  ...answers,
  async read() {
    const { ctx } = await start([]);
    const tools = userDataTools(ctx.map);
    if (!tools) throw new Error("no tools");
    // While it reads, the panel says so.
    return soon(
      tools.addUrl(`${CORS}/x.${format}`).then((r): Outcome => {
        if (r.ok) return "something";
        expect(tools.data.store.get().layers).toEqual([]);
        if (/only (links to other files|has pictures)/.test(r.error)) return "unknown";
        return /has no (features|data rows)/.test(r.error) ? "none" : "failed";
      }),
    );
  },
});
const CSV = "lat,lon,name\n20,10,Alpha\n21,11,Beta\n22,12,Gamma\n";
const FILES: Reader[] = [
  file("kml", { good: GOOD_KMLS, empty: EMPTY_KMLS, unsure: NOT_ALL_READ, wrong: WRONG_KML }),
  file("kmz", {
    good: GOOD_KMZS,
    empty: EMPTY_KMLS.map(kmz),
    unsure: NOT_ALL_READ.map(kmz),
    wrong: WRONG_KML.map(kmz),
  }),
  // With entries that have no usable place, the panel says just that.
  file("geojson", { good: GOOD_GEOJSONS, empty: EMPTY_GEOJSONS, wrong: WRONG_GEOJSON.slice(0, 10) }),
  file("csv", {
    good: [
      CSV,
      ...[";", "\t", "|"].map((sign) => CSV.replaceAll(",", sign)),
      CSV.replace(/\w+/g, '"$&"').replace('Alpha"', 'Alpha, the ""first"""'),
      `\uFEFF${CSV}`,
      CSV.replaceAll("\n", "\r\n"),
      CSV.replace("lat,lon", "Latitude,Longitude"),
    ],
    empty: ["lat,lon,name\n", "\uFEFFlat;lon;name\r\n"],
    wrong: ["name,colour\nAlpha,red\n", "lat,lon\nnorth,east\n"],
    cutLooksWhole: "nothing in a CSV says where it ends",
  }),
];

// ---------- What is asked at the clicked point ----------

const request = (source: object, over: object = {}): IdentifyRequest => ({
  app: { hosts: { "data.test": { cors: true } } } as unknown as AppConfig,
  cfg: { id: "x", title: "X", source, ...over } as unknown as LayerConfig,
  inst: { uid: "u", id: "x", opacity: 1, visible: true } as LayerInstance,
  when: dayWindow(DAY),
  lonLat: HERE,
  pixel: [5, 5],
  resolution: 1000,
  map: {} as never,
  signal: new AbortController().signal,
  keyed: (u) => u,
});
const asks = async (provider: IdentifyProvider, r: IdentifyRequest) =>
  said(await ask(provider as { identify(r: IdentifyRequest): Promise<Answer<unknown>> }, r, LIMIT_MS));

const COLOURS = (...entries: string[]) =>
  `<ColorMaps><ColorMap title="No Data"><Entries><ColorMapEntry rgb="9,9,9" transparent="false" nodata="true"/></Entries></ColorMap>` +
  `<ColorMap><Entries>${entries.join("")}</Entries></ColorMap></ColorMaps>\n`;
const colour = (rgb: string, value: string) =>
  `<ColorMapEntry rgb="${rgb}" transparent="false" value="${value}"/>`;
// The colour of the picture below comes last, so a map that was cut off does not have it.
const GOOD_COLOURS = COLOURS(colour("1,2,3", "[0,1)"), colour("4,5,6", "[1,2)"), colour("40,50,60", "[2,3)"));
/** A picture of one colour, as the browser below reads it: "PNG 256 40,50,60,255 END". */
const picture = (rgba: string, size = 256) => `PNG ${size} ${rgba} END`;
function browserReadsPictures(): void {
  let pixels: Uint8ClampedArray;
  vi.stubGlobal("createImageBitmap", async (blob: Blob) => {
    const [, size, rgba] = /^PNG (\d+) ([\d,]+) END$/.exec(await blob.text()) ?? [];
    if (!size || !rgba) throw new Error("The source image could not be decoded.");
    const [width, colours] = [Number(size), rgba.split(",").map(Number)];
    pixels = new Uint8ClampedArray(width * width * 4).map((_, i) => colours[i % 4] ?? 0);
    return { width, height: width, close() {} };
  });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    drawImage() {},
    getImageData: () => ({ data: pixels }),
  } as never);
}
const pointValue = (other: (url: string) => Body): (() => Promise<Outcome>) => {
  const { data } = service;
  const source = {
    type: "gibs-wmts",
    url: `${CORS}/tiles/{z}/{y}/{x}.png`,
    maxZoom: 2,
    colormap: `${CORS}/colours.xml`,
    time: { step: "P1D" },
  };
  return () => {
    browserReadsPictures();
    const answers = service.data;
    service.data = (url) => {
      const fixed = other(url);
      return fixed === undefined ? (answers === data ? send("") : answers(url)) : send(fixed);
    };
    return asks(gibsValue(createColormaps()), request(source));
  };
};
const POINTS: Reader[] = [
  {
    name: "point value: the colour map",
    bad: "failed",
    good: [GOOD_COLOURS, `<?xml version="1.0" encoding="UTF-8"?>\n<!-- v1.3 -->\n${GOOD_COLOURS}`],
    wrong: [GPX, COLOURS(), COLOURS(colour("1,2,3", "[0,1)"))],
    read: pointValue((url) => (url.endsWith(".png") ? picture("40,50,60,255") : undefined)),
  },
  {
    name: "point value: the picture",
    bad: "failed",
    good: [picture("40,50,60,255"), picture("1,2,3,255")],
    empty: [picture("0,0,0,0"), picture("9,9,9,255")], // transparent, and the colour for no data
    wrong: [picture("200,200,200,255"), picture("40,50,60,255", 1)],
    read: pointValue((url) => (url.endsWith(".xml") ? GOOD_COLOURS : undefined)),
  },
  {
    name: "features of a picture layer (ArcGIS query)",
    bad: "failed",
    good: [
      { features: [{ attributes: { OBJECTID: 1, name: "Alpha" } }] },
      { displayFieldName: "name", fields: [], features: [{ attributes: { name: null }, geometry: null }] },
      { exceededTransferLimit: true, ...esriList([ESRI_ALPHA]) },
    ],
    empty: [{ features: [] }, { displayFieldName: "", fields: [], features: [] }],
    wrong: [
      ...WRONG_LISTS,
      { features: [{}] },
      { features: [null] },
      { features: [{ attributes: "Alpha" }] },
    ],
    read: () =>
      asks(
        mapServerQuery,
        request({ type: "arcgis-mapserver", url: `${CORS}/x/MapServer` }, { popup: { query: { layer: 1 } } }),
      ),
  },
];

// ---------- Live readings ----------

const NOW = Date.parse(`${DAY}T12:00:00Z`);
const live = (name: string, read: LiveReader, answers: Pick<Reader, "good" | "empty" | "wrong">): Reader => ({
  name: `live reading: ${name}`,
  bad: "failed",
  ...answers,
  async read() {
    const ask = { url: `${CORS}/live`, parser: "x", units: "m", maxAgeHours: 24 };
    return said(await fetchLive(read, ask, new AbortController().signal, NOW, LIMIT_MS));
  },
});
const series = (...values: Body[]) => ({
  value: {
    timeSeries: [{ variable: { variableName: "Flow", noDataValue: -999999 }, values: [{ value: values }] }],
  },
});
const LIVE: Reader[] = [
  live("usgs-iv", (json) => parseUsgsIv(json), {
    good: [
      series({ value: "1.5", dateTime: `${DAY}T10:00:00Z` }),
      series({ value: "1.5", qualifiers: ["P"], dateTime: `${DAY}T05:15:00.000-05:00` }),
      series({ value: 0, dateTime: `${DAY}T10:00:00Z` }),
    ],
    empty: [series(), { value: { timeSeries: [] } }],
    wrong: [
      ...[
        {},
        [],
        null,
        "text",
        7,
        { value: {} },
        { value: { timeSeries: {} } },
        { value: { timeSeries: [null] } },
      ],
      { value: { timeSeries: [{}] } },
      { value: { timeSeries: [{ values: [] }] } },
      series({}),
      series(null),
      series({ value: "high", dateTime: `${DAY}T10:00:00Z` }),
      series({ value: "1.5", dateTime: "today" }),
    ],
  }),
  live("coops-latest", (json, r) => parseCoopsLatest(json, r.units), {
    good: [
      { data: [{ t: `${DAY} 10:00`, v: "1.5" }] },
      {
        metadata: { id: "1", name: "Alpha" },
        data: [{ t: `${DAY} 10:00`, v: "-0.21", s: "", f: "0,0", q: "p" }],
      },
    ],
    empty: [{ error: { message: "No data was found. This product may not be offered at this station." } }],
    wrong: [
      ...[{}, [], null, "text", 7, { data: {} }, { data: [{}] }, { data: [null] }],
      { data: [{ t: `${DAY} 10:00`, v: "high" }] },
      { data: [{ t: "today", v: "1.5" }] },
      { data: [{ t: `${DAY} 10:00` }] },
    ],
  }),
  live("one that lets everything through", (json) => json as never, {
    good: [
      [{ label: "", value: 1, units: "", time: NOW }],
      [
        { label: "Flow", value: 0, units: "m", time: NOW },
        { label: "Level", value: -1, units: "m", time: NOW },
      ],
    ],
    empty: [[]],
    wrong: [{}, null, "text", 7, [{}], [null], [{ label: "", value: "1", units: "", time: "now" }]],
  }),
];

// ---------- Data files of the site: what is known about a layer ----------

const client = () =>
  createSnapshotClient("https://sites.test/", "snapshots/", async (url) => service.data(url));
const picturesOf = `${CORS}/x/ImageServer`;
const arcgisImage = (service: string) => ({ type: "arcgis-image", url: `${service}/exportImage` });
const sst = { id: "sst", title: "SST", status: "active", source: arcgisImage(`${CORS}/own/ImageServer`) };
const alone = sst as unknown as LayerConfig;
// Its own source stopped long ago; the file has the dates of the service that takes over.
const dated = { ...sst, fallbacks: [{ source: arcgisImage(picturesOf) }] } as unknown as LayerConfig;
const stopped = { ...noLatestDates, latestFor: () => ({ latest: "2019-12-31" as const }) };
const spans = (span: Body) => ({ generated: DAY, down: {}, sources: { [picturesOf]: span } });
const times = (days: Body) => ({
  generated: `${DAY}T00:00:00Z`,
  days: 2,
  layers: { sst: { step: "PT1H", days } },
});
const NO_FILES = [{}, [], null, "text", 7];
const SITE_FILES: Reader[] = [
  {
    // "none" is the claim that the layer's file is not there, which takes the layer off the list.
    name: "availability (index.json)",
    bad: "unknown",
    good: [
      { generated: DAY, files: { "x.json": { generated: DAY, ok: true } } },
      { files: { "x.json": {} } },
    ],
    saysGood: "unknown",
    empty: [{ generated: DAY, files: {} }, { files: { "y.json": {} } }],
    wrong: [...NO_FILES, { files: null }, { files: [] }, { files: "x" }],
    read: () => soon(snapshotMissing(client(), "x.json").then((why) => (why ? "none" : "unknown"))),
  },
  {
    name: "latest dates (latest.json)",
    bad: "unknown",
    good: [
      { generated: DAY, layers: { sst: { latest: DAY } } },
      { layers: { sst: { latest: DAY, first: "2002-06-01" }, other: { latest: null } } },
    ],
    empty: [{ generated: DAY, layers: {} }],
    saysEmpty: "unknown",
    wrong: [
      ...NO_FILES,
      ...[{ layers: [] }, { layers: "x" }, { layers: { sst: null } }, { layers: { sst: DAY } }],
      ...[{ layers: { sst: {} } }, { layers: { sst: { latest: 7 } } }],
    ],
    read: () => soon(loadLatestDates(client()).then((d) => (d.latestFor("sst") ? "something" : "unknown"))),
  },
  {
    // "none" is the claim that no service has the day.
    name: "coverage (coverage.json), the dates",
    bad: "unknown",
    good: [
      spans({ start: "2020-01-01", end: "2020-12-31" }),
      spans({ start: "2020-01-01", end: "2030-12-31", gaps: [DAY] }),
      spans({ start: "2020-01-01", end: "2030-12-31", gaps: ["2026-12-01/2026-12-31"] }),
    ],
    saysGood: "none",
    empty: [{ generated: DAY, down: {}, sources: {} }],
    saysEmpty: "unknown",
    wrong: [
      ...NO_FILES,
      ...[
        { sources: null },
        { sources: [] },
        { sources: "x" },
        spans(null),
        spans(7),
        spans("2020"),
        spans({}),
      ],
      ...[spans({ start: 7, end: 8 }), spans({ start: "soon", end: "late" }), spans({ end: "2020" + "x" })],
      ...[7, [null], [{}], ["always"], "2026-12-10"].map((gaps) =>
        spans({ start: "2020-01-01", end: "2030-12-31", gaps }),
      ),
    ],
    read: () =>
      soon(
        loadCoverage(client(), stopped).then((c) =>
          c.of(dated, dayWindow(DAY), AT).covered && !c.lacks(dated, 1, dayWindow(DAY), AT)
            ? "unknown"
            : "none",
        ),
      ),
  },
  {
    name: "coverage (coverage.json), a source that is gone",
    bad: "unknown",
    good: [
      { generated: DAY, down: { sst: { state: "removed" } }, sources: {} },
      { down: { sst: { state: "removed", since: DAY, note: "x" } } },
    ],
    saysGood: "none",
    wrong: [
      ...[
        { down: null },
        { down: [] },
        { down: "sst" },
        { down: { sst: null } },
        { down: { sst: "removed" } },
      ],
      ...[
        { down: { sst: {} } },
        { down: { sst: { state: "x" } } },
        { down: { sst: { state: ["removed"] } } },
      ],
    ],
    read: () =>
      soon(
        loadCoverage(client(), noLatestDates).then((c) =>
          c.of(alone, dayWindow(DAY), AT).none ? "none" : "unknown",
        ),
      ),
  },
  {
    name: "time slots (slots.json)",
    bad: "unknown",
    good: [times({ [DAY]: "0000,0100" }), times({ [DAY]: "0000", "2026-12-11": "" })],
    empty: [times({ [DAY]: "" })],
    wrong: [
      ...NO_FILES,
      ...[
        { layers: null },
        { layers: [] },
        { layers: "x" },
        { layers: { sst: null } },
        { layers: { sst: {} } },
      ],
      ...[null, 7, false, [], {}, "midnight", "00:00,01:00"].map((day) => times({ [DAY]: day })),
      times("x"),
    ],
    async read() {
      const index = createSlotIndex(client(), { now: () => new Date("2026-12-20T00:00:00Z") });
      index.ensure();
      await settle();
      const slots = index.slotsFor("sst", DAY);
      return slots === null ? "unknown" : slots.length ? "something" : "none";
    },
  },
];

// ---------- A service's own words about its product ----------

let descriptions = 0;
const words = (
  format: ServiceDescription["format"],
  answers: Pick<Reader, "good" | "wrong"> & Partial<Reader>,
): Reader => ({
  name: `description: ${format}`,
  bad: "failed",
  ...answers,
  // The dialog says "Loading the description…" meanwhile. An address is only read once, so each has its own.
  read: () =>
    soon(
      loadDescription({ format, url: `${CORS}/about/${descriptions++}` } as ServiceDescription).then(
        () => "something",
        () => "failed",
      ),
    ),
});
const WORDS: Reader[] = [
  words("worldview-html", {
    good: [
      "<h1>Temperature</h1><p>What the satellite saw of the sea, day by day.</p>",
      "What the satellite saw of the sea.\n",
      `\n<!-- v2 --><div class="x"><p>What the satellite saw of <a href="https://x.test">the sea</a>.</p></div>`,
    ],
    wrong: [{}, [], { title: "x" }, GPX],
    cutLooksWhole: "it is a piece of a page, without an end of its own",
  }),
  words("stac", {
    good: [
      { title: "T", description: "What the satellite saw." },
      {
        type: "Collection",
        stac_version: "1.0.0",
        links: [],
        description: "What the satellite saw.",
        title: "T",
      },
    ],
    wrong: [{}, [], null, "text", 7, { description: "" }, { description: 7 }],
  }),
];

// ---------- The table ----------

const HTML = `<!DOCTYPE html><html><head><title>Sign in</title></head><body><p>Please sign in, or try later.</p></body></html>`;
const half = (body: Body) => bytesOf(body).slice(0, Math.floor(bytesOf(body).length / 2));
const BAD: Record<string, (reader: Reader) => (() => Response | Promise<Response>)[]> = {
  "HTTP 500": () => [() => send("", 500)],
  "a JSON error with HTTP 200": () => [
    () => send({ error: { code: 400, message: "Failed to execute query.", details: [] } }),
    () => send({ error: "Invalid token" }),
  ],
  "an HTML page": () => [() => send(HTML), () => send(HTML.replace("<!DOCTYPE html>", "<!-- a proxy -->\n"))],
  "an XML error report": () => [
    () =>
      send(
        `<?xml version="1.0"?><ServiceExceptionReport version="1.3.0"><ServiceException code="x">No such layer</ServiceException></ServiceExceptionReport>`,
      ),
  ],
  "an empty body": () => [() => send("")],
  "a file cut off half way": ({ good }) => good.map((body) => () => send(half(body))),
  "data of the wrong shape": ({ wrong }) => wrong.map((body) => () => send(body)),
  "no answer at all": () => [() => new Promise<Response>(() => {})],
  "no connection": () => [() => Promise.reject(new TypeError("Failed to fetch"))],
};

afterEach(() => vi.restoreAllMocks());

describe.each([...LAYERS, ...FILES, ...POINTS, ...LIVE, ...SITE_FILES, ...WORDS])("$name", (reader) => {
  const reads = (answer: () => Response | Promise<Response>) => {
    portals.splice(0).forEach((p) => p.dispose());
    localStorage.clear();
    service.data = answer;
    return reader.read();
  };

  it.each<[string, Body[] | undefined, Outcome]>([
    ["with data", reader.good, reader.saysGood ?? "something"],
    ["a true empty answer", reader.empty, reader.saysEmpty ?? "none"],
    ["a file that does not say whether there is something", reader.unsure, "unknown"],
  ])("%s", async (_what, bodies = [], expected) => {
    const outcomes: string[] = [];
    for (const [i, body] of bodies.entries()) outcomes.push(`${i}: ${await reads(() => send(body))}`);
    expect(outcomes).toEqual(bodies.map((_, i) => `${i}: ${expected}`));
  });

  it.each(Object.entries(BAD))("%s", async (what, answersOf) => {
    // While a file is on its way, the panel says so; so does the dialog with the description.
    const waits = what === "no answer at all" && /file|description/.test(reader.name);
    const whole = what === "a file cut off half way" && reader.cutLooksWhole;
    const expected = whole ? "something" : waits ? "unknown" : reader.bad;
    const outcomes: string[] = [];
    const answers = answersOf(reader);
    for (const [i, answer] of answers.entries()) outcomes.push(`${i}: ${await reads(answer)}`);
    expect(outcomes).toEqual(answers.map((_, i) => `${i}: ${expected}`));
  });
});

it("the user reads the service's own words about a file from a link", async () => {
  service.data = () => send({ error: { code: 400, message: "Failed to execute query.", details: [] } });
  const { ctx } = await start([]);
  const answer = await userDataTools(ctx.map)?.addUrl(`${CORS}/x.kml`);
  expect(answer).toEqual({ ok: false, error: "x.kml could not be read as KML: Failed to execute query." });
});

it("covers every type of layer that draws what it loads", () => {
  const own = ["own", "own-promise"]; // of the test portal itself
  const types = KINDS.map(({ type }) => type).filter((type) => !own.includes(type));
  for (const type of types)
    expect(LAYERS.map(({ name }) => name).join()).toContain(
      type === "kml" ? "KML" : type === "user" ? "user" : type,
    );
});
