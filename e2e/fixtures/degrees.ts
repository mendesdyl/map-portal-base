// A portal in EPSG:4326 and the services behind it, all made up. What a tile shows is worked out here from its place
// in the world and from nothing in src, so a picture in the wrong place shows up as a wrong colour.
import type { Page } from "@playwright/test";
import { CORS, mockNetwork, type MockedNetwork } from "../../testing/network";
import { openPortal } from "../../testing/page";
import { makePng } from "../../testing/png";

type Rgba = [number, number, number, number];

/** 512 px tiles from the top left corner of the world, 288 degrees wide at the first level: 5 by 3 at the third. */
export const GRID = { size: 512, first: 0.5625, levels: 7 };

/** Every whole degree has a class of its own, unlike those around it. */
export const classAt = (lon: number, lat: number): number =>
  (7 * (Math.floor(lon) + 180) + 31 * (Math.floor(lat) + 90)) % 200;
export const classRgb = (i: number): [number, number, number] => [i, 255 - i, 100];
/** Ground of the basemaps: a board of ten degree squares, red by longitude and green by latitude. */
export const groundRgb = (lon: number, lat: number): [number, number, number] => [
  Math.floor(lon / 10) % 2 ? 60 : 180,
  Math.floor(lat / 10) % 2 ? 60 : 180,
  40,
];

/** A tile of the grid, painted by longitude and latitude. */
const degreeTile = (z: number, x: number, y: number, paint: (lon: number, lat: number) => Rgba) => {
  const { size, first } = GRID;
  const step = first / 2 ** z;
  return makePng(size, (i, j) => {
    const lon = -180 + (x * size + i + 0.5) * step;
    const lat = 90 - (y * size + j + 0.5) * step;
    return Math.abs(lon) > 180 || Math.abs(lat) > 90 ? [0, 0, 0, 0] : paint(lon, lat);
  });
};
/** The same for a tile in Web Mercator, 256 px, the world in one tile at level 0. */
const mercatorTile = (z: number, x: number, y: number, paint: (lon: number, lat: number) => Rgba) =>
  makePng(256, (i, j) => {
    const lon = ((x + (i + 0.5) / 256) / 2 ** z) * 360 - 180;
    const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + (j + 0.5) / 256)) / 2 ** z))) * 180) / Math.PI;
    return paint(lon, lat);
  });

const COLORMAP = `<ColorMaps><ColorMap><Entries><ColorMapEntry rgb="0,0,0" transparent="true" nodata="true"/>${Array.from(
  { length: 200 },
  (_, i) =>
    `<ColorMapEntry rgb="${classRgb(i).join(",")}" transparent="false" value="[${i.toFixed(1)},${(i + 1).toFixed(1)})"/>`,
).join("")}</Entries></ColorMap></ColorMaps>`;

const grid = {
  origin: [-180, 90],
  extent: [-180, -90, 180, 90],
  levels: GRID.levels,
  zoomOffset: 0,
  resolution: GRID.first,
};
const tiling = { projection: "EPSG:4326", tileSize: GRID.size, grid };
const layer = (id: string, more: Doc & { source: Doc }) => ({
  id,
  title: id,
  group: "g",
  kind: "overlay",
  status: "active",
  attribution: "Test",
  ...more,
});

/** Places that the feature service has, by name. */
export const PLACES: Record<string, [number, number]> = {
  Equator: [10.5, 0.5],
  North: [10.5, 60.5],
  South: [10.5, -60.5],
  East: [179.9, 20],
  West: [-179.9, 40],
};

type Doc = Record<string, unknown>;
export interface Files {
  "app.json": Doc;
  "layertree.json": Doc;
  "palettes.json": Doc;
  "layers.json": { layers: (Doc & { source: Doc })[] };
}
const CONFIG: Files = {
  "app.json": {
    title: "In degrees",
    shortTitle: "Degrees",
    map: { projection: "EPSG:4326" },
    view: { center: [0, 0], zoom: 3, minZoom: 1, maxZoom: 12 },
    defaultBasemap: "ground",
    defaultDaysBack: 1,
    basemaps: [
      {
        id: "ground",
        title: "Ground",
        url: "https://tiles.test/ground/{z}/{y}/{x}.png",
        attribution: "Test",
        maxZoom: GRID.levels - 1,
        ...tiling,
      },
      {
        id: "mercator",
        title: "Mercator",
        url: "https://tiles.test/mercator/{z}/{y}/{x}.png",
        attribution: "Test",
        maxZoom: 6,
      },
    ],
    featuredLayers: ["values"],
    hosts: { "tiles.test": { cors: true, maxConnections: 6 } },
    layerFiles: ["layers.json"],
    modules: {},
    snapshotsPath: "snapshots/",
    links: [],
  },
  "layertree.json": {
    groups: [{ id: "g", title: "Layers", layers: ["values", "places", "asked", "pins", "bare"] }],
  },
  "palettes.json": {
    palettes: [{ id: "grey", label: "Grey", stops: ["#000000", "#ffffff"], swatch: ["#000000", "#ffffff"] }],
  },
  "layers.json": {
    layers: [
      layer("values", {
        kind: "gridded",
        style: { palette: "grey", min: 0, max: 200, units: "u", scale: "linear" },
        downloads: [
          { id: "all", label: "Whole file", url: "https://files.test/{YYYYMMDD}.nc" },
          {
            id: "part",
            label: "Subset",
            url: "https://files.test/cut?box={west},{south},{east},{north}&d={YYYYMMDD}",
          },
        ],
        source: {
          type: "gibs-wmts",
          url: "https://tiles.test/values/{YYYY}-{MM}-{DD}/{z}/{y}/{x}.png",
          layer: "values",
          maxZoom: GRID.levels - 1,
          colormap: "https://tiles.test/colours.xml",
          time: { step: "P1D" },
          ...tiling,
        },
      }),
      layer("places", {
        popup: { title: ["{name}"], fields: [{ field: "name", label: "Name" }] },
        source: {
          type: "arcgis-featureserver",
          url: "https://tiles.test/places/FeatureServer/0",
          symbol: { radius: 2, fill: "#0000ff", stroke: "#0000ff", strokeWidth: 0 },
        },
      }),
      layer("asked", {
        popup: { title: ["{name}"], fields: [{ field: "name", label: "Name" }], query: { layer: 3 } },
        source: { type: "arcgis-mapserver", url: "https://tiles.test/asked/MapServer" },
      }),
      layer("pins", {
        source: {
          type: "pins",
          color: "#ff0000",
          pins: Object.values(PLACES).map((at, i) => ({ at, value: i })),
        },
      }),
      layer("bare", {
        source: { type: "arcgis-image", url: "https://tiles.test/image/ImageServer/exportImage" },
      }),
    ],
  },
};

/** What the ArcGIS services were asked, in order. */
export interface Asked {
  places: URLSearchParams[];
  box: URLSearchParams[];
}

/** Opens the portal. `change` edits its files, by name, before it reads them. */
export async function openDegrees(
  page: Page,
  query = "",
  change?: (files: Files) => void,
): Promise<MockedNetwork & Asked> {
  const files = structuredClone(CONFIG);
  change?.(files);
  const asked: Asked = { places: [], box: [] };
  const png = (body: Buffer) => ({ contentType: "image/png", headers: CORS, body });
  const pictures = new Map<string, Buffer>();
  const picture = (key: string, make: () => Buffer) => {
    const body = pictures.get(key) ?? make();
    pictures.set(key, body);
    return png(body);
  };
  const part = (url: URL) =>
    /(\d+)\/(-?\d+)\/(-?\d+)\.png$/.exec(url.pathname)!.slice(1).map(Number) as [number, number, number];
  const inBox = (p: URLSearchParams) => {
    const { xmin, ymin, xmax, ymax } = JSON.parse(p.get("geometry")!) as Record<string, number>;
    return Object.entries(PLACES).filter(
      ([, [x, y]]) => x >= xmin! && x <= xmax! && y >= ymin! && y <= ymax!,
    );
  };
  const network = await mockNetwork(page, [
    [/\/colours\.xml$/, (r) => r.fulfill({ contentType: "text/xml", headers: CORS, body: COLORMAP })],
    [
      /\/values\//,
      (r, url) => {
        const [z, y, x] = part(url);
        return r.fulfill(
          picture(`v${z}/${y}/${x}`, () =>
            degreeTile(z, x, y, (lon, lat) => [...classRgb(classAt(lon, lat)), 255]),
          ),
        );
      },
    ],
    [
      /\/ground\//,
      (r, url) => {
        const [z, y, x] = part(url);
        return r.fulfill(
          picture(`g${z}/${y}/${x}`, () => degreeTile(z, x, y, (lon, lat) => [...groundRgb(lon, lat), 255])),
        );
      },
    ],
    [
      /\/mercator\//,
      (r, url) => {
        const [z, y, x] = part(url);
        return r.fulfill(
          picture(`m${z}/${y}/${x}`, () =>
            mercatorTile(z, x, y, (lon, lat) => [...groundRgb(lon, lat), 255]),
          ),
        );
      },
    ],
    [
      /\/places\/FeatureServer\/0\/query/,
      (r, url) => {
        asked.places.push(url.searchParams);
        const features = inBox(url.searchParams).map(([name, [x, y]], i) => ({
          attributes: { OBJECTID: i + 1, name },
          geometry: { x, y },
        }));
        return r.fulfill({
          headers: CORS,
          json: {
            objectIdFieldName: "OBJECTID",
            geometryType: "esriGeometryPoint",
            spatialReference: { wkid: Number(url.searchParams.get("outSR")) },
            features,
          },
        });
      },
    ],
    [
      /\/asked\/MapServer\/3\/query/,
      (r, url) => {
        asked.box.push(url.searchParams);
        return r.fulfill({
          headers: CORS,
          json: {
            features: [{ attributes: { OBJECTID: 1, name: "Answer" }, geometry: { x: 10.5, y: 60.5 } }],
          },
        });
      },
    ],
    [/\/(export|exportImage)$/, (r) => r.fulfill(picture("clear", () => makePng(1, () => [0, 0, 0, 0])))],
  ]);
  await page.route("**/degrees/**", (route) => {
    const file = new URL(route.request().url()).pathname.replace("/degrees/config/", "");
    const json = (files as unknown as Record<string, unknown>)[file];
    return json ? route.fulfill({ json }) : route.fulfill({ status: 404, body: "" });
  });
  await openPortal(page, `/e2e/pages/degrees.html${query}`);
  return Object.assign(network, asked);
}
