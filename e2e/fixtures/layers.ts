// Layers the tests add to the demo config: a second daily layer with values (no backup service), an hourly one,
// a dated KML overlay and tiles without a date. `openApp()` adds them to every page. RECENT is only on the pages that add it.
const GIBS = "https://gibs.earthdata.nasa.gov/wmts/epsg3857/best";

const values = (layer: string, time: string) => ({
  type: "gibs-wmts",
  url: `${GIBS}/${layer}/default/${time}/GoogleMapsCompatible_Level7/{z}/{y}/{x}.png`,
  layer,
  maxZoom: 7,
});

export const LEVEL = {
  id: "level",
  legacyId: "LEVELc",
  title: "Sea level anomaly",
  group: "sst",
  kind: "data",
  status: "active",
  version: "2.0",
  dataType: "NRT",
  description: "Height of the sea surface against its long-term mean.",
  attribution: "Test Data Office",
  info: { url: "https://docs.example/level" },
  source: {
    ...values("Test_Sea_Level", "{YYYY}-{MM}-{DD}"),
    colormap: "https://gibs.earthdata.nasa.gov/colormaps/v1.3/Test_Sea_Level.xml",
    time: { step: "P1D" },
  },
  style: {
    palette: "cmocean_balance",
    min: -0.5,
    max: 0.5,
    scale: "linear",
    sliderMin: -2,
    sliderMax: 2,
    units: "m",
  },
};

export const HOURLY = {
  id: "hourly",
  title: "Sea surface temperature, hourly",
  group: "sst",
  kind: "data",
  status: "active",
  dataType: "NRT",
  attribution: "Test Data Office",
  source: {
    ...values("Test_Hourly_Temperature", "{YYYY}-{MM}-{DD}T{HH}:{mm}:00Z"),
    colormap: "https://gibs.earthdata.nasa.gov/colormaps/v1.3/GHRSST_Sea_Surface_Temperature.xml",
    units: { offset: 273.15 },
    time: { step: "PT1H", lagMinutes: 60 },
  },
  style: {
    palette: "turbo",
    min: 273,
    max: 305,
    scale: "linear",
    sliderMin: 271,
    sliderMax: 308,
    units: "K",
  },
};

export const TRACKS = {
  id: "tracks",
  title: "Ground tracks",
  group: "events",
  kind: "overlay",
  status: "active",
  attribution: "Test Data Office",
  popup: { title: ["Track {name}"] },
  source: { type: "kml", url: "https://sampleserver6.arcgisonline.com/tracks/{YYYYMMDD}.kml", format: "kml" },
};

export const COASTLINES = {
  id: "coastlines",
  title: "Coastlines",
  group: "reference",
  kind: "reference",
  status: "active",
  attribution: "Test Data Office",
  source: {
    type: "xyz-time",
    url: `${GIBS}/Coastlines/default/GoogleMapsCompatible_Level9/{z}/{y}/{x}.png`,
    projection: "EPSG:3857",
    tileSize: 256,
    minZoom: 0,
    maxZoom: 9,
  },
};

/** A layer that takes a window, and of that only the last hours: of a window of days it shows less than it is asked. */
export const RECENT = {
  ...LEVEL,
  id: "recent",
  legacyId: undefined,
  title: "Sea level, the last hours",
  shortTitle: "Sea level, hours",
  source: {
    ...LEVEL.source,
    url: `${GIBS}/Test_Recent/{start}_{end}/{z}/{y}/{x}.png`,
    time: { step: "PT10M", window: { minute: { min: 60, max: 1440 } } },
  },
};
