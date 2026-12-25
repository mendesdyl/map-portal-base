// Shared types: the contract between config JSON, the store, the URL codec, the map and the UI.
// The JSON Schemas in /schemas describe the same shapes; keep the two in step (scripts/validate-config.mjs
// checks the JSON, `tsc` checks the code).
import type { TourConfig } from "./tour";
import type { NoticesConfig } from "./notices";

/** ISO calendar date, UTC: "YYYY-MM-DD". */
export type IsoDate = string;
/** UTC time of day: "HH:mm". */
export type IsoTime = string;
export type LonLat = [lon: number, lat: number];
export type Extent4326 = [west: number, south: number, east: number, north: number];

// ---------- app.json ----------

export interface BasemapConfig {
  id: string;
  title: string;
  /** Tile URL with {z}/{x}/{y}; may contain {date} (YYYY-MM-DD), filled from the app date. */
  url: string;
  attribution: string;
  maxZoom: number;
  /** Optional transparent labels overlay drawn above data layers. */
  labelsUrl?: string;
  thumbnail?: string;
}

/**
 * How a host's WMS spells styles, when it differs from the names in our config and URLs. Applied to
 * requests only (src/map/sources/threddsParams.ts); palette ids in state and permalinks never change.
 */
export interface WmsStyleDialect {
  /** Style syntax (`boxfill`, `raster`, `barb`, `vector`) to the server's style name. */
  prefixes?: Record<string, string>;
  /** Our palette id to the server's palette name; ids not listed are sent as they are. */
  palettes?: Record<string, string>;
}

export interface HostPolicy {
  /** True when the host sends Access-Control-Allow-Origin, so images can use crossOrigin="anonymous". */
  cors: boolean;
  /**
   * True when the host's WMS honours BELOWMINCOLOR / ABOVEMAXCOLOR (verified live, see
   * reports/palette-params-live.md). Missing = not verified: the "outside the range" control is hidden.
   */
  outsideRange?: boolean;
  /**
   * True when the host may be shown in an `<iframe>` (it sends no X-Frame-Options or CSP frame-ancestors;
   * verified live, see RESEARCH.md). Missing = false: the point popup shows a link instead of ERDDAP's table.
   */
  frame?: boolean;
  /** Missing = the host takes our style and palette names unchanged. */
  wmsStyles?: WmsStyleDialect;
  /**
   * Most tile requests to keep open at once (6 = the browser's limit per HTTP/1.1 host). Further tiles
   * wait in the app, where the nearest to the view centre goes first. Missing = no limit (HTTP/2 hosts).
   */
  maxConnections?: number;
  /** Id in services.json of the service that runs on this host, for layers that don't name one. */
  service?: string;
}

/**
 * A key the user must supply before a service answers. The user types their own key once; it is kept in
 * this browser only (services/serviceKeys.ts), never in the URL, a snapshot or the repository.
 */
export interface ServiceKeyConfig {
  /** What the service calls it, e.g. "MAP_KEY". */
  label: string;
  /** Where to get one. */
  helpUrl: string;
  help?: string;
  /** How requests carry it: a query parameter `name`, or the `{key}` token in the source's URLs. */
  in: "query" | "token";
  name?: string;
  /** Hosts (https only) that may receive the key. A request to any other host is sent without it. */
  hosts: string[];
  /** Regular expression a key must match, to catch paste mistakes. */
  pattern?: string;
}

/** Who serves a layer's pictures: shown as "Displayed via" in the layer description. */
export interface ServiceConfig {
  id: string;
  /** Full name, e.g. "NASA GIBS (Global Imagery Browse Services)". */
  name: string;
  shortName?: string;
  /** Page about the service. */
  url: string;
  attribution?: string;
  licenseUrl?: string;
  /** Present only when the service needs the user's own key. */
  key?: ServiceKeyConfig;
}

/** config/services.json */
export interface ServicesConfig {
  services: ServiceConfig[];
}

/** When the map gives up on a layer's current service and tries the next one. */
export interface FallbackPolicy {
  /** Failed tiles with none loaded before moving on. Default 3. */
  failures?: number;
  /** Milliseconds without a single answer before moving on. Default 15000. */
  timeoutMs?: number;
}

export type ThemeMode = "system" | "dark" | "light";

/** One movable window's size and first position, from app.json `ui.windows.<id>`. All fields optional. */
export interface WindowConfig {
  width?: number;
  height?: number;
  minWidth?: number;
  minHeight?: number;
  /** CSS height of the bottom sheet on phones (<= 640px), e.g. "60vh". */
  phoneHeight?: string;
  /** Where the window first appears; a remembered position wins. */
  anchor?: "left" | "center" | "right" | "drawer";
  /** For `anchor: "drawer"`: space in px between the open drawer and the window. */
  gap?: number;
  /** Explicit first position in px from the top-left; overrides the anchor on that axis. */
  x?: number;
  y?: number;
}

/** Who answers questions about the data (app.json `contact`). */
export interface ContactConfig {
  name: string;
  email: string;
  /** Page with their other contact details. */
  url: string;
}

export interface AppConfig {
  title: string;
  shortTitle: string;
  view: { center: LonLat; zoom: number; minZoom: number; maxZoom: number };
  defaultBasemap: string;
  /** Start date = today − N days when the URL names none (data lag; the portal uses 2). */
  defaultDaysBack: number;
  /** Shell defaults. Optional; see resolveUi() for the fallbacks. */
  ui?: {
    defaultPanel?: string | null;
    theme?: ThemeMode;
    dateStrip?: { days?: number };
    /** Colour bar under each active layer in the Layers panel (default true). */
    layerListPalette?: boolean;
    /** Date bar behaviour: `collapseBelowHeight` (CSS px, default 420, 0 = never) retracts it to its pill on short screens. */
    dateBar?: { collapseBelowHeight?: number };
    /** Widest the drawer (and menus opening from it) may reach from the left edge, as a fraction of the viewport width. */
    maxPanelWidth?: number;
    /** Tallest the left drawer may be, as a fraction of the viewport height. */
    maxPanelHeight?: number;
    /** Legend: `startCollapsed` (default true) loads it showing only its toggle and close buttons. */
    legend?: { startCollapsed?: boolean };
    /** ERDDAP value table framed in the point popup (no relay); see resolvePointFrame(). */
    pointFrame?: {
      maxFrames?: number;
      height?: number;
      popupWidth?: number;
      slowAfterMs?: number;
      cropTop?: number;
      cropLeft?: number;
    };
    /** ERDDAP's coverage table framed in the layer description; see resolveCoverageFrame(). */
    coverageFrame?: {
      width?: number;
      height?: number;
      cropTop?: number;
      cropLeft?: number;
      slowAfterMs?: number;
    };
    /** Feature sections of the point popup (KML placemarks, ArcGIS features); see resolveFeaturePopup(). */
    featurePopup?: { width?: number; queryWaitMs?: number };
    /** Movable windows by id (see resolveWindow()). */
    windows?: Record<string, WindowConfig>;
  };
  basemaps: BasemapConfig[];
  /** Layers shown when the URL names none. One is picked at random, as the original portal does. */
  featuredLayers: string[];
  /** Optional CORS relay. When url is null every relay feature uses its fallback. */
  relay: { url: string | null };
  /** Help desk of the data provider, offered where a layer's data is missing. Absent = no link. */
  contact?: ContactConfig;
  /** Google Tag Manager container id (GTM-XXXX), injected at build time on the release site only. null disables. */
  analytics: { gtmId: string | null };
  /** Keyed by host name. Hosts not listed are treated as not CORS-enabled. */
  hosts: Record<string, HostPolicy>;
  /** Layer config files under config/, loaded in order and merged. */
  layerFiles: string[];
  modules: Record<string, boolean>;
  /** Toolkit modules (file under config/); absent = no toolkit. */
  toolkitFile?: string;
  /** Icons, colours and limits of the My data panel (file under config/). */
  userDataFile?: string;
  /** Guided tour steps (file under config/); absent = no tour. */
  tourFile?: string;
  /** Notices (file under config/); absent = none. */
  noticesFile?: string;
  /** Services that serve layers (file under config/); absent = none. */
  servicesFile?: string;
  /** Automatic switch to a layer's next service; see FallbackPolicy. */
  fallback?: FallbackPolicy;
  /** Units glossary (file under config/): full names for the short units layers show; absent = none. */
  unitsFile?: string;
  snapshotsPath: string;
  /** ERDDAP griddap root, for layers that name an `erddapId` but have no subset template. */
  erddapBase?: string;
  links: { name: string; url: string }[];
}

// ---------- layers/*.json ----------

export type LayerStatus = "active" | "test" | "ended" | "unavailable";
export type LayerKind = "data" | "imagery" | "overlay" | "reference";
export type ScaleType = "linear" | "log";
/**
 * What a gridded layer draws for values outside the colour range: "default" is the server's own
 * behaviour (opaque black), "extend" paints the palette's end colour, "transparent" draws nothing.
 */
export type OutsideMode = "default" | "extend" | "transparent";
export interface OutsideRange {
  below: OutsideMode;
  above: OutsideMode;
}

export interface LayerStyle {
  palette: string;
  min: number;
  max: number;
  scale: ScaleType;
  sliderMin: number;
  sliderMax: number;
  units: string;
  /** Default for values outside min..max; each side missing = "default" (server behaviour). */
  outside?: Partial<OutsideRange>;
}

/** How a date becomes a file path or a request parameter. See src/time/CLAUDE.md. */
export interface TimeTemplate {
  /** Time code from the portal's dataset id (d, t, p, m, w, h, c, f, z, b, x, N, S, T, e, g, o, v, y). */
  code: string;
  /** Directory template (portal `threddsDateDir`), e.g. "YYYY/". Default "". */
  dir?: string;
  /** Date-token template (portal `fileBaseFormat`), substituted into `fileBase` at <fbftag>. Default "". */
  file?: string;
  /** Portal `fileBase`: literal file name used by some codes in place of `file`. */
  fileBase?: string;
  /** Native step of the product, used by the date bar ("P1D", "PT10M", "P1M", ...). */
  step: string;
  /** Latest-date lag in days the UI should assume before snapshots load. */
  lagDays?: number;
  /** Latest-slot lag in minutes for sub-daily layers (GOES tiles appear 20 to 50 minutes late). */
  lagMinutes?: number;
}

/** One row of a feature popup's field list. */
export interface PopupField {
  /** Attribute name on the feature. */
  field: string;
  label: string;
  units?: string;
  format?: "text" | "number" | "date" | "datetime";
  /** Splits a "label: value; label: value" string into one row per part. */
  split?: string;
}

/** What a click on a feature of this layer shows in the point popup (see services/featurePopup.ts). */
export interface PopupConfig {
  /** Templates (`{field}`, `{@id}` = the feature id); the first whose result is not blank wins. */
  title?: string[];
  fields?: PopupField[];
  /** Field names hidden from `description: "fields"`. */
  hide?: string[];
  /** How a KML `description` is shown. Default "html" for kml and snapshot-vector layers, else off. */
  description?: "html" | "fields" | "text" | false;
  /** Links; `href` is a template whose values are URL-encoded. Only http(s) results are shown. */
  links?: { href: string; label: string }[];
  /** A feature field holding an array of `{text, href}` links. */
  linksField?: string;
  /** Features to leave out, by field value (`@id` = the feature id). */
  skip?: { field: string; equals: string }[];
  /** arcgis-mapserver only: ask the service for the features at the click. */
  query?: { layer: number; tolerancePx?: number; maxRecords?: number };
  /** A reading fetched when the popup opens (templated URL, named parser). */
  live?: { url: string; parser: "usgs-iv" | "coops-latest"; units?: string; maxAgeHours?: number };
}

/** How the provider processed the data: near real-time, or standard (science quality, reanalysis, reprocessed). */
export type DataType = "NRT" | "STD";

interface LayerBase {
  /** Feature popup settings; `false` turns the popup off. See PopupConfig. */
  popup?: PopupConfig | false;
  id: string;
  legacyId?: string;
  title: string;
  shortTitle?: string;
  group: string;
  kind: LayerKind;
  status: LayerStatus;
  statusNote?: string;
  /** The data product's version as the provider states it, without a leading "v". */
  version?: string;
  /** Absent when the provider does not say. */
  dataType?: DataType;
  /** Observed lag of the newest file in days. Documentation and the live smoke check only; the app ignores it. */
  latencyDays?: number;
  /** Layers sharing an exclusive group behave like a radio set (one active at a time). */
  exclusiveGroup?: string;
  description?: string;
  info?: { url?: string; doi?: string; sampleImage?: string; metadataUrl?: string; coverageUrl?: string };
  attribution?: string;
  minZoom?: number;
  maxZoom?: number;
}

export interface ThreddsWmsSource {
  type: "thredds-wms";
  /** WMS base, ending in "/"; the time engine appends the dated file path. */
  base: string;
  layer: string;
  /** Extra WMS params copied from the portal's wmsString (NUMCOLORBANDS, LOGSCALE, ...). */
  params: Record<string, string>;
  /** STYLES prefix: STYLES={styleSyntax}/{palette}. "barb" and "vector" are wind/current arrows. */
  styleSyntax: "boxfill" | "raster" | "barb" | "vector";
  /** How the server's values become the layer's units (a stand-in may serve °C for a layer in kelvin). */
  units?: ValueUnits;
  time: TimeTemplate;
}

export interface ArcGisImageSource {
  type: "arcgis-image";
  /** exportImage (ImageServer) or export (MapServer) URL. */
  url: string;
  params: Record<string, string>;
  time?: TimeTemplate;
}

export interface XyzTimeSource {
  type: "xyz-time";
  /** Tokens: {z} {x} {y} {-y} plus time tokens (see src/time). */
  url: string;
  projection: "EPSG:3857" | "EPSG:4326";
  tileSize: number;
  minZoom: number;
  maxZoom: number;
  /** Tile grid origin and resolutions for non-standard grids (OCView 4326, 512 px). */
  grid?: { origin: LonLat; extent: Extent4326; levels: number; zoomOffset: number };
  time?: TimeTemplate;
  /**
   * CORS-readable directory listing that names the available dates as `YYYYMMDD/` entries; the
   * template may use {YYYY}. Lets the app find the latest date with data (services/latestDate.ts).
   */
  latest?: {
    listing: string;
    /** "YYYYDOYHHmm": entries are time slots (GOES), so the listing also gives the latest time of day. */
    format?: "YYYYDOYHHmm";
  };
}

export interface KmlSource {
  type: "kml";
  /** URL with {YYYYMMDD} for dated files, or a static URL. */
  url: string;
  /** URL served for today's date (portal `today` files), cache-busted on load. */
  todayUrl?: string;
  format: "kml" | "kmz";
  /** True when the host blocks CORS and the file is read from public/snapshots instead. */
  snapshot?: string;
  /** Overrides the KML's own styles (reference layers that should look uniform). */
  symbol?: VectorSymbol;
}

/** Plain vector styling from config, so no colours live in `src/`. CSS colours. */
export interface VectorSymbol {
  stroke?: string;
  strokeWidth?: number;
  fill?: string;
  /** Point radius in px. */
  radius?: number;
}

export interface ArcGisServiceSource {
  type: "arcgis-mapserver" | "arcgis-featureserver";
  url: string;
  tiled?: boolean;
  layers?: string;
  symbol?: VectorSymbol;
}

/**
 * A vector file the scheduled Action mirrors into public/snapshots/ because its origin sends no
 * CORS headers (NDBC buoys, NHC storms, GOES fire). Unavailable when the file is missing.
 */
export interface SnapshotVectorSource {
  type: "snapshot-vector";
  /** Path under the snapshots folder. */
  file: string;
  format: "kml" | "kmz" | "geojson";
  /** The live (non-CORS) URL the snapshot is made from, for documentation and info links. */
  origin?: string;
  symbol?: VectorSymbol;
}

/** One colour class of a class-break renderer. A value falls in the first break whose `max` it does not exceed. */
export interface PointClass {
  label: string;
  color: string;
  /** Lower bound, for the legend text only. */
  min?: number;
  /** Inclusive upper bound; absent on the last class. */
  max?: number;
}

export interface PointClasses {
  /** Record field the classes read. */
  field: string;
  title?: string;
  unit?: string;
  breaks: PointClass[];
  /** Used for records whose field is missing. */
  missing?: { label: string; color: string };
}

/**
 * Points read from a JSON snapshot (`{ [records]: [{ id, lon, lat, ... }] }`). Used for point sets whose
 * origin CSV sends no CORS headers; every record field becomes a feature property.
 */
export interface SnapshotPointsSource {
  type: "snapshot-points";
  /** File under the snapshots folder. */
  file: string;
  /** Key of the record array in that file. */
  records: string;
  idField?: string;
  lonField?: string;
  latField?: string;
  labelField?: string;
  origin?: string;
  symbol?: VectorSymbol;
  classes?: PointClasses;
}

/**
 * How a source whose pixels we can read (CORS) is painted in the layer's own palette: the pixel gives a
 * value, the value gives a colour. So a replacement service looks like the layer it stands in for, and the
 * palette, colour range and crop controls keep working.
 */
export interface ValueUnits {
  /** Layer units = service value * scale + offset (Kelvin layer, Celsius service: offset 273.15). */
  scale?: number;
  offset?: number;
}

/** NASA GIBS: tiles already coloured with a published colour map, which is inverted to get values back. */
export interface GibsWmtsSource {
  type: "gibs-wmts";
  /** Tile URL with {z} {x} {y} and time tokens (see src/time/template.ts). EPSG:3857, 256 px. */
  url: string;
  /** GIBS layer identifier. */
  layer: string;
  maxZoom: number;
  /** Colour map XML (v1.3). */
  colormap: string;
  units?: ValueUnits;
  time: TimeTemplate;
}

/** Copernicus Marine WMTS: asked for a grey ramp over the wanted range, which is then repainted. */
export interface CmemsWmtsSource {
  type: "cmems-wmts";
  /** Service endpoint, without a query string. */
  url: string;
  /** product/dataset/variable */
  layer: string;
  maxZoom: number;
  units?: ValueUnits;
  /** Draw arrows (the service's own vector style) instead of a repainted colour field. */
  vector?: boolean;
  time: TimeTemplate;
}

/** ERDDAP griddap `.transparentPng`, one request per tile, asked for a grey ramp and repainted. */
export interface ErddapImageSource {
  type: "erddap-image";
  /** ".../erddap/griddap/<datasetID>", no extension. */
  base: string;
  variable: string;
  /** Fixed selectors between time and latitude, e.g. "[(0.0)]" for an altitude axis. */
  extraDims?: string;
  /** Longitudes run 0..360 instead of -180..180. */
  lon360?: boolean;
  units?: ValueUnits;
  time: TimeTemplate;
}

/** One evenly spaced axis of an ERDDAP grid. */
export interface GridAxis {
  /** Lowest and highest coordinate. */
  min: number;
  max: number;
  step: number;
  /** The dataset lists this axis from high to low, so selectors must too. */
  descending?: boolean;
}

export interface Grid {
  lat: GridAxis;
  lon: GridAxis;
}

/**
 * An ERDDAP griddap picture shown as the server paints it, for servers that let no page read their answers
 * (no CORS): the grid and the colours come from config, and the layer's palette and range do not apply.
 */
export interface ErddapPictureSource {
  type: "erddap-picture";
  /** ".../erddap/griddap/<datasetID>", no extension. */
  base: string;
  variable: string;
  extraDims?: string;
  /** Longitudes run -180..180. */
  grid: Grid;
  /** Time of day the daily grids are stamped with, "HH:MM" UTC (default 12:00). ERDDAP takes the nearest. */
  timeOfDay?: IsoTime;
  /** An ERDDAP palette name with its colours (low to high, for the legend), and the range in the server's units. */
  colorBar: {
    palette: string;
    stops: string[];
    min: number;
    max: number;
    scale: ScaleType;
    units?: string;
  };
  /** The picture paints "nothing here" white: leave that out, so the map shows through. */
  hideWhite?: boolean;
  time: TimeTemplate;
}

export interface GeoJsonSource {
  type: "geojson" | "csv-points";
  url: string;
}

export type LayerSource =
  | ThreddsWmsSource
  | ArcGisImageSource
  | XyzTimeSource
  | GibsWmtsSource
  | CmemsWmtsSource
  | ErddapImageSource
  | ErddapPictureSource
  | KmlSource
  | ArcGisServiceSource
  | GeoJsonSource
  | SnapshotVectorSource
  | SnapshotPointsSource;

export interface DataAccess {
  erddapId?: string;
  erddapSubset?: string;
  timeseries?: string;
  ncss?: string;
  ncssVars?: string;
  wcs?: string;
  iso?: string;
  fileServer?: string;
}

/** Where a service publishes its own words about a product; fetched when the description opens. */
export interface ServiceDescription {
  /** worldview-html: NASA Worldview's layer text. stac: Copernicus product JSON. erddap-info: /info/<id>/index.json. */
  format: "worldview-html" | "stac" | "erddap-info";
  url: string;
}

/** Another service that can draw the layer when the ones before it can't. */
export interface LayerFallback {
  /** Id in services.json. */
  service: string;
  source: LayerSource;
  /** The replacement's own product name. */
  product: string;
  /** How it differs from the layer's own data (sensor, resolution, averaging), in plain words. */
  differs?: string;
  /** The replacement product's own version and data type (see LayerBase). */
  version?: string;
  dataType?: DataType;
  /** The product's page. */
  url?: string;
  description?: ServiceDescription;
  attribution?: string;
  /** Dates it covers; outside them it is skipped. `end` absent = ongoing. */
  start?: IsoDate;
  end?: IsoDate;
}

export interface LayerConfig extends LayerBase {
  source: LayerSource;
  /** Id in services.json; absent = the service of the source's host (`hosts.<host>.service`). */
  service?: string;
  /** Tried in order when `source` does not answer. */
  fallbacks?: LayerFallback[];
  style?: LayerStyle;
  legend?: { url: string };
  data?: DataAccess;
}

export interface LayerTreeNode {
  id: string;
  title: string;
  /** Layer ids, in display order. */
  layers?: string[];
  /** Also list every layer matching these fields, in config order (resolved by loadConfig into `layers`). */
  include?: { group?: string; kind?: LayerKind };
  children?: LayerTreeNode[];
  /** Initially expanded in the drawer. */
  open?: boolean;
}

export interface PaletteConfig {
  id: string;
  title: string;
  /** Offered first in the palette picker (the original portal's palette buttons). */
  featured?: boolean;
  /** CSS gradient stops used to draw the swatch in the UI. */
  swatch: string[];
  /** The portal's original server palette sampled low to high; colour bars draw from these (else `swatch`). */
  stops?: string[];
  /** Hosts whose own version of this palette looks different, sampled the same way (core/palettes.ts). */
  hostStops?: Record<string, string[]>;
}

// ---------- toolkit.json ----------

export interface ToolkitLink {
  name: string;
  url: string;
  description?: string;
}

export interface ToolkitLayerRef {
  /** A layer id from config. */
  layer: string;
  note?: string;
}

export interface ToolkitGraph {
  id: string;
  label: string;
  /** Which rows of a series the graph draws. */
  rows: "annual" | "monthly";
  /** Chart title; {name} and the other record fields, and {month}, are filled in. */
  title: string;
  /** Offer a month selector and keep only that month's rows. */
  pickMonth?: boolean;
  /** Offer a linear-regression trend line. */
  trend?: boolean;
  /** Join the points with a line (default true). */
  lines?: boolean;
}

export interface ToolkitSeries {
  /** Snapshot file: `series[id] = { annual, monthly }`, with `columns` naming each row's cells. */
  file: string;
  origin?: string;
  valueColumn: string;
  errorColumn?: string;
  axisLabel: string;
  valueLabel: string;
  unit?: string;
  yMin?: number;
  yMax?: number;
  graphs: ToolkitGraph[];
}

export interface ToolkitModule {
  id: string;
  /** services: layers to add; links: directory links; info: text and links; points: a point layer with graphs. */
  type: "services" | "links" | "info" | "points";
  title: string;
  summary?: string;
  paragraphs?: string[];
  links?: ToolkitLink[];
  layers?: ToolkitLayerRef[];
  // points modules
  layer?: string;
  noun?: string;
  labelTemplate?: string;
  listTemplate?: string;
  satellite?: { paragraphs: string[]; layers: ToolkitLayerRef[] };
  extent?: { url: string; stroke?: string; strokeWidth?: number };
  series?: ToolkitSeries;
}

export interface ToolkitConfig {
  modules: ToolkitModule[];
}

/** config/userdata.json */
export interface UserDataConfig {
  limits: { maxFileBytes: number; maxFeatures: number; maxStoredBytes: number; maxCsvRows: number };
  marker: {
    minSize: number;
    maxSize: number;
    defaultSize: number;
    defaultIcon: string;
    defaultColor: string;
    lineColor: string;
    lineWidth: number;
  };
  colors: { id: string; label: string; value: string }[];
  icons: { id: string; label: string; path: string; anchor?: [number, number] }[];
}

/** `units.json`: raw `style.units` string (as in the layer configs) → its full name. */
export interface UnitsConfig {
  units: Record<string, { name: string }>;
}

export interface Config {
  app: AppConfig;
  /** Units glossary; undefined when app.json names no `unitsFile`. */
  units?: UnitsConfig;
  /** Services by id; empty when app.json names no `servicesFile`. */
  services?: Map<string, ServiceConfig>;
  /** Toolkit modules; undefined when app.json names no `toolkitFile`. */
  toolkit?: ToolkitConfig;
  /** My data options; undefined when app.json names no `userDataFile`. */
  userData?: UserDataConfig;
  /** Guided tour; undefined when app.json names no `tourFile`. */
  tour?: TourConfig;
  /** Notices; undefined when app.json names no `noticesFile`. */
  notices?: NoticesConfig;
  layers: Map<string, LayerConfig>;
  tree: LayerTreeNode[];
  palettes: PaletteConfig[];
}

// ---------- runtime state ----------

/**
 * One active layer on the map. Several instances may share a layer id (study layers pinned to
 * different dates). Optional fields fall back to the layer's config defaults.
 */
export interface LayerInstance {
  /** Unique per instance, stable for the session (not written to the URL). */
  uid: string;
  id: string;
  opacity: number;
  visible: boolean;
  palette?: string;
  range?: [number, number];
  scale?: ScaleType;
  /** Values below the range minimum / above the maximum; missing = the layer's config default. */
  outside?: OutsideRange;
  /**
   * Crop window in data units, inside the colour range: the colours keep their place on `range` and
   * only values inside the window are drawn (needs a host that supports transparency outside the range).
   */
  crop?: [number, number];
  /** Pins this instance to a date instead of following the app date (study layers). */
  date?: IsoDate;
  /** Parameters this version of the app doesn't model; kept so URLs round-trip. */
  extra?: Record<string, string>;
}

export interface ViewState {
  center: LonLat;
  zoom: number;
}

export interface AppState {
  view: ViewState;
  date: IsoDate;
  /** Optional time of day for sub-daily layers (GOES 10-minute steps). */
  time: IsoTime | null;
  /** End of a date range (time series, downloads). null = single date. */
  dateEnd: IsoDate | null;
  basemap: string;
  /** Bottom → top draw order. */
  layers: LayerInstance[];
  /** uid of the layer the legend and tools focus on. */
  selected: string | null;
}
