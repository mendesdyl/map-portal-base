// The outside world of every browser test: public map services answered from fixtures, everything else refused, so
// the suite runs without a network. Routed on the browser context: a test's own `page.route` wins over it.
import type { Page, Route } from "@playwright/test";
import { strToU8, zipSync } from "fflate";
import { makePng } from "./png";

const CORS = { "access-control-allow-origin": "*" };

/** Colour of value class `i` (0 to 199) in the tiles and colour maps below. */
const classRgb = (i: number): [number, number, number] => [i, 255 - i, 100];
const CLASSES = 200;
/** A tile whose columns run from the lowest class (left) to the highest (right). */
const valueTile = makePng(256, (x) => [...classRgb(Math.floor((x * CLASSES) / 256)), 255]);
const pictureTile = makePng(256, (x, y) => [40, 90, (x + y) % 256, 255]);
/** The labels some basemaps draw over the data: a frame round each tile, clear inside. */
const labelsTile = makePng(256, (x, y) => [255, 255, 255, Math.min(x, y) === 0 ? 255 : 0]);

/** A GIBS colour map: 200 classes from `min` in steps of `step`. */
const colormap = (min: number, step: number) => {
  const at = (i: number) => (min + i * step).toFixed(3);
  const entries = Array.from(
    { length: CLASSES },
    (_, i) =>
      `<ColorMapEntry rgb="${classRgb(i).join(",")}" transparent="false" value="[${at(i)},${at(i + 1)})"/>`,
  );
  return `<ColorMaps><ColorMap><Entries><ColorMapEntry rgb="0,0,0" transparent="true" nodata="true"/>${entries.join("")}</Entries></ColorMap></ColorMaps>`;
};

const place = (name: string, population: number, lonLat: string) =>
  `<Placemark><name>${name}</name><description><![CDATA[<table><tr><td>CITY_NAME</td><td>${name}</td></tr><tr><td>POP</td><td>${population}</td></tr></table>]]></description><Point><coordinates>${lonLat}</coordinates></Point></Placemark>`;
const citiesKmz = Buffer.from(
  zipSync({
    "doc.kml": strToU8(
      `<kml xmlns="http://www.opengis.net/kml/2.2"><Document>${place("Hamilton", 854, "-64.78,32.29")}${place("Miami", 442241, "-80.19,25.76")}</Document></kml>`,
    ),
  }),
);

export const QUAKES = {
  objectIdFieldName: "OBJECTID",
  geometryType: "esriGeometryPoint",
  spatialReference: { wkid: 3857 },
  fields: [{ name: "OBJECTID", type: "esriFieldTypeOID" }],
  features: [
    {
      attributes: {
        OBJECTID: 1,
        mag: 5.4,
        place: "120 km N of Testville",
        eventTime: Date.UTC(2026, 11, 9, 10, 30),
        depth: 12.5,
        url: "https://earthquake.usgs.gov/earthquakes/eventpage/test1",
      },
      geometry: { x: -7_569_725, y: 2_632_018 }, // -68, 23
    },
  ],
};

const png = (route: Route, body: Buffer) => route.fulfill({ contentType: "image/png", headers: CORS, body });
const text = (route: Route, contentType: string, body: string) =>
  route.fulfill({ contentType, headers: CORS, body });

/** Answers by address, first match wins. */
const ANSWERS: [RegExp, (route: Route, url: URL) => Promise<void>][] = [
  [/^gibs\.\S+\/colormaps\/\S*Sea_Level/, (r) => text(r, "text/xml", colormap(-1, 0.01))],
  [/^gibs\.\S+\/colormaps\//, (r) => text(r, "text/xml", colormap(0, 0.16))],
  [/^gibs\.\S+\/(GHRSST_|Test_)/, (r) => png(r, valueTile)],
  // Picture layers have holes, as satellite imagery does: every other column is missing.
  [
    /^gibs\.\S+(TrueColor|GeoColor)\S*\/(\d+)\.\w+$/,
    (r, u) =>
      Number(/\/(\d+)\.\w+$/.exec(u.pathname)![1]) % 2
        ? r.fulfill({ status: 404, headers: CORS, body: "" })
        : png(r, pictureTile),
  ],
  [/^gibs\./, (r) => png(r, pictureTile)],
  [/^server\.arcgisonline\.com\/\S+_Reference\/\S+\/tile\//, (r) => png(r, labelsTile)],
  [/^server\.arcgisonline\.com\/\S+\/tile\//, (r) => png(r, pictureTile)],
  [/^sampleserver6\.\S+\/export(Image)?$/, (r) => png(r, pictureTile)],
  [
    /^sampleserver6\.\S+SampleWorldCities\S+\/query$/,
    (r) => r.fulfill({ contentType: "application/vnd.google-earth.kmz", headers: CORS, body: citiesKmz }),
  ],
  [
    /^sampleserver6\.\S+WorldTimeZones\S+\/query$/,
    (r) =>
      text(
        r,
        "application/json",
        JSON.stringify({ features: [{ attributes: { ZONE: -5 } }], fields: [{ name: "ZONE" }] }),
      ),
  ],
  [/^services9\.arcgis\.com\/\S+\/query$/, (r) => text(r, "application/json", JSON.stringify(QUAKES))],
  [
    /^worldview\.\S+\.html$/,
    (r) => text(r, "text/html", "<p>What the backup layer shows, from the service's own page.</p>"),
  ],
];

const known = new WeakMap<Page, string[]>();

/** Answer every request that leaves this machine. Returns the addresses asked for (live array). Safe to call twice. */
export async function mockNetwork(page: Page): Promise<string[]> {
  const had = known.get(page);
  if (had) return had;
  const urls: string[] = [];
  known.set(page, urls);
  page.on("request", (r) => {
    if (/^https?:\/\/(?!localhost[:/])/.test(r.url())) urls.push(r.url());
  });
  await page.context().route(/^https?:\/\/(?!localhost[:/])/, (route) => {
    const url = new URL(route.request().url());
    const answer = ANSWERS.find(([pattern]) => pattern.test(url.host + url.pathname));
    return answer ? answer[1](route, url) : route.abort();
  });
  return urls;
}
