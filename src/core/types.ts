// Shared types: the contract between config JSON, the store, the URL codec, the map and the UI.
// The JSON Schemas in /schemas describe the same shapes; keep the two in step (scripts/validate-config.mjs
// checks the JSON, `tsc` checks the code).
import type { TourConfig } from "./tour";
import type { NoticesConfig } from "./notices";

/** ISO calendar date, UTC: "YYYY-MM-DD". */
export type IsoDate = string;
/** UTC time of day: "HH:mm". */
export type IsoTime = string;
/** A moment in UTC, to the minute: "YYYY-MM-DDTHH:mmZ". */
export type IsoInstant = string;

/**
 * The window of time the portal looks at, always seen from its end: whole days (1 to 31), or the minutes (10 to
 * 1440) up to a moment. Make and change one with src/time/window.ts, which keeps it in range and out of the future.
 */
export type When =
  | { readonly unit: "day"; readonly end: IsoDate; readonly days: number }
  | { readonly unit: "minute"; readonly end: IsoInstant; readonly minutes: number };
export type LonLat = [lon: number, lat: number];
export type Extent4326 = [west: number, south: number, east: number, north: number];

/** What the map can be drawn in, and tiles can come in. In EPSG:4326 the units are degrees, in EPSG:3857 metres. */
export type ProjectionCode = "EPSG:3857" | "EPSG:4326";

/** How a service cuts its map into tiles. Left out: Web Mercator, 256 px, the world in one tile at level 0. */
export interface Tiling {
  /** The projection of the tiles. In another one than the map's they are redrawn, and small dots and text go soft. */
  projection?: ProjectionCode;
  /** Width and height of a tile in pixels. */
  tileSize?: number;
  /** The service's own grid, in the units of its projection. Then `levels` counts, not `maxZoom`. */
  grid?: TileGridConfig;
}

export interface TileGridConfig {
  /** The top left corner that the tiles are counted from. */
  origin: [x: number, y: number];
  /** The part of the world that has tiles: left, bottom, right, top. */
  extent: [left: number, bottom: number, right: number, top: number];
  levels: number;
  /** What `{z}` is at the first level. */
  zoomOffset: number;
  /** Units per pixel at the first level, half of it at the next. Left out: `extent` is one tile tall there. */
  resolution?: number;
}

// ---------- app.json ----------

export interface BasemapConfig extends Tiling {
  id: string;
  title: string;
  /** Tile URL with {z}/{x}/{y}; may contain {date} (YYYY-MM-DD), the last day of the portal's window. */
  url: string;
  attribution: string;
  maxZoom: number;
  /** Optional transparent labels overlay drawn above data layers. */
  labelsUrl?: string;
}

export interface HostPolicy {
  /** True when the host sends Access-Control-Allow-Origin, so images can use crossOrigin="anonymous". */
  cors: boolean;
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

/** A portal's own colours, "#rrggbb" for each theme. Left out: the base's neutral ones. */
export interface LookConfig {
  /** Buttons, the selected day, counts. The text on it is black or white, whichever reads better. */
  accent?: { light?: string; dark?: string };
  /** The colour of the glass: near white for light, near black for dark. */
  tint?: { light?: string; dark?: string };
}

/** One movable window's size and first position, from app.json `ui.windows.<id>`. All fields optional. */
export interface WindowConfig {
  width?: number;
  height?: number;
  minWidth?: number;
  minHeight?: number;
  /** Height of the bottom sheet in a narrow portal: px, or a share of the portal's height, e.g. "60vh". */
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

/**
 * The fields that a portal adds to app.json. It says what they are, once, and then reads them from `config.app` like
 * any other. The config check wants the same from their schema (`--app-fields`):
 *
 *     declare module "map-portal-base" {
 *       interface OwnAppFields { flights?: { file: string } }
 *     }
 */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- a portal fills it
export interface OwnAppFields {}
/** The same for the fields that a portal adds to its layers (`--layer-fields`), which it reads from the LayerConfig. */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- a portal fills it
export interface OwnLayerFields {}

export interface AppConfig extends OwnAppFields {
  title: string;
  shortTitle: string;
  /** The page's description for search engines and link previews. Read at build time. */
  description?: string;
  /** One paragraph under Help, About. */
  about?: string;
  view: { center: LonLat; zoom: number; minZoom: number; maxZoom: number };
  /** `projection`: what the map is drawn in, "EPSG:3857" (Web Mercator) unless given. A zoom level is as wide in both. */
  map?: { projection?: ProjectionCode };
  defaultBasemap: string;
  /** Start date = today − N days when the URL names none (data arrives late). */
  defaultDaysBack: number;
  /** Shell defaults. Optional; see resolveUi() for the fallbacks. */
  ui?: {
    defaultPanel?: string | null;
    theme?: ThemeMode;
    /** The portal's accent and glass colours; see lookTokens(). */
    look?: LookConfig;
    dateStrip?: { days?: number };
    /** Colour bar under each active layer in the Layers panel (default true). */
    layerListPalette?: boolean;
    /** Date bar behaviour: `collapseBelowHeight` (CSS px, default 420, 0 = never) retracts it to its pill on short screens. */
    dateBar?: { collapseBelowHeight?: number };
    /** Widest the drawer (and menus opening from it) may reach from the left edge, as a fraction of the portal's width. */
    maxPanelWidth?: number;
    /** Tallest the left drawer may be, as a fraction of the portal's height. */
    maxPanelHeight?: number;
    /** Legend: `startCollapsed` (default true) loads it showing only its toggle and close buttons. */
    legend?: { startCollapsed?: boolean };
    /** Feature sections of the point popup (KML placemarks, ArcGIS features); see resolveFeaturePopup(). */
    featurePopup?: { width?: number; queryWaitMs?: number };
    /** Movable windows by id (see resolveWindow()). */
    windows?: Record<string, WindowConfig>;
  };
  basemaps: BasemapConfig[];
  /** Layers shown when the URL names none. One is picked at random. */
  featuredLayers: string[];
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
  links: { name: string; url: string }[];
}

// ---------- layers/*.json ----------

export type LayerStatus = "active" | "test" | "ended" | "unavailable";
export type LayerKind = "data" | "imagery" | "overlay" | "reference";
export type ScaleType = "linear" | "log";
/**
 * What a gridded layer draws for values outside the colour range: "default" is opaque black, "extend" paints the palette's end colour, "transparent" draws nothing.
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
  /** Few colour bands instead of a smooth palette, on the map and in the colour bars. */
  bands?: number;
  /** Default for values outside min..max; each side missing = "default" (server behaviour). */
  outside?: Partial<OutsideRange>;
}

/** How often a layer has new data. Its URL carries the date itself (tokens of src/time/template.ts). */
export interface TimeTemplate {
  /** ISO 8601 step, used by the date bar ("P1D", "PT10M", "P1M", ...). */
  step: string;
  /** Minutes until a sub-daily slot can be asked for, since data arrives late. */
  lagMinutes?: number;
  /**
   * The layer shows a whole window, of the lengths given here: of days, of minutes, or both. Without it the layer
   * shows the one day or slot at the window's end. Minutes need a step shorter than a day.
   */
  window?: { day?: LengthRange; minute?: LengthRange };
}

/** The shortest and the longest window a layer takes, in days (1 to 31) or in minutes (10 to 1440). */
export interface LengthRange {
  min: number;
  max: number;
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
  title?: readonly string[];
  fields?: PopupField[];
  /** Field names hidden from `description: "fields"`. */
  hide?: string[];
  /** How a KML `description` is shown. Default "html" for source types that are `clickable`, else off. */
  description?: "html" | "fields" | "text" | false;
  /** Links; `href` is a template whose values are URL-encoded. Only http(s) results are shown. */
  links?: { href: string; label: string }[];
  /** A feature field holding an array of `{text, href}` links. */
  linksField?: string;
  /** Features to leave out, by field value (`@id` = the feature id). */
  skip?: { field: string; equals: string }[];
  /** arcgis-mapserver only: ask the service for the features at the click. */
  query?: { layer: number; tolerancePx?: number; maxRecords?: number };
  /** A reading fetched when the popup opens: templated URL, and the live reader (a feature's) that reads it. */
  live?: { url: string; parser: string; units?: string; maxAgeHours?: number };
}

/** How the provider processed the data: near real-time, or standard (science quality, reanalysis, reprocessed). */
export type DataType = "NRT" | "STD";

interface LayerBase extends OwnLayerFields {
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
  /** Layers sharing an exclusive group behave like a radio set (one active at a time). */
  exclusiveGroup?: string;
  description?: string;
  info?: { url?: string; doi?: string; sampleImage?: string; metadataUrl?: string; coverageUrl?: string };
  attribution?: string;
  minZoom?: number;
  maxZoom?: number;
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
  projection: ProjectionCode;
  tileSize: number;
  minZoom: number;
  maxZoom: number;
  /** For another grid than one tile as wide as the world at level 0 (e.g. EPSG:4326, 512 px). */
  grid?: TileGridConfig;
  time?: TimeTemplate;
}

export interface KmlSource {
  type: "kml";
  /** URL with {YYYYMMDD} for dated files, or a static URL. */
  url: string;
  /** URL served for today's date (some services keep it under a fixed name), cache-busted on load. */
  todayUrl?: string;
  format: "kml" | "kmz";
  /** True when the host blocks CORS and the file is read from public/snapshots instead. */
  snapshot?: string;
  /** Overrides the KML's own styles (reference layers that should look uniform). */
  symbol?: VectorSymbol;
  /** Missing: one day, when the URL has a date. */
  time?: TimeTemplate;
}

/** Plain vector styling from config, so no colours live in `src/`. CSS colours. */
export interface VectorSymbol {
  stroke?: string;
  strokeWidth?: number;
  fill?: string;
  /** Point radius in px. */
  radius?: number;
}

/** The fields of Tiling are about the tiles of a `tiled` service. */
export interface ArcGisServiceSource extends Tiling {
  type: "arcgis-mapserver" | "arcgis-featureserver";
  url: string;
  tiled?: boolean;
  layers?: string;
  symbol?: VectorSymbol;
}

/**
 * A vector file shipped with the site under the snapshots folder, for data whose origin sends no CORS headers.
 * Unavailable when the file is missing.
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
export interface GibsWmtsSource extends Tiling {
  type: "gibs-wmts";
  /** Tile URL with {z} {x} {y} and time tokens (see src/time/template.ts). */
  url: string;
  /** GIBS layer identifier. */
  layer: string;
  maxZoom: number;
  /** Colour map XML (v1.3). */
  colormap: string;
  units?: ValueUnits;
  time: TimeTemplate;
}

/**
 * A source type that a feature brings. Only these fields mean something to the base; the rest is between the
 * config and the feature, which casts to its own type.
 */
export interface FeatureSource {
  type: string;
  /** Finds the service (by host) and tells whether the host lets browsers read it. */
  url?: string;
  origin?: string;
  /** Present when the layer has a date: the date bar follows its step. */
  time?: TimeTemplate;
  [option: string]: unknown;
}

export type LayerSource =
  | ArcGisImageSource
  | XyzTimeSource
  | GibsWmtsSource
  | KmlSource
  | ArcGisServiceSource
  | SnapshotVectorSource
  | SnapshotPointsSource
  | FeatureSource;

/** What the rest of the portal must know about a source type. Whoever registers the type says so. */
export interface SourceTraits {
  /**
   * We read its pixels and paint them in the layer's own palette, so palette, colour range, crop and
   * out-of-range controls all work whatever the server supports.
   */
  repainted?: boolean;
  /**
   * Its features carry their own name and description, so a click shows them even when the layer has no
   * `popup` in its config.
   */
  clickable?: boolean;
}

/** One way to get a layer's data: a link, filled in with the selected date and extent. */
export interface DownloadConfig {
  id: string;
  /** What it is, e.g. "Full file". */
  label: string;
  /** One line under the label: what the file holds, its format. */
  help?: string;
  /**
   * Time tokens (src/time/template.ts), {start} and {end} (YYYY-MM-DD, the same day without a range) and
   * {west} {south} {east} {north}. With the last four it counts as cut to the extent.
   */
  url: string;
  /** Name to save under, with the same tokens. Absent = the last part of the URL's path. */
  filename?: string;
}

/** Where a service publishes its own words about a product; fetched when the description opens. */
export interface ServiceDescription {
  /** worldview-html: NASA Worldview's layer text. stac: a STAC collection or product (JSON). */
  format: "worldview-html" | "stac";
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
  /** Offered in the download menu and the cart, in this order. */
  downloads?: DownloadConfig[];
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
  /** Offered first in the palette picker. */
  featured?: boolean;
  /** CSS gradient stops used to draw the swatch in the UI. */
  swatch: string[];
  /** Colours low to high: they paint the map and the colour bars (else `swatch`). */
  stops?: string[];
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

export interface ToolkitModule {
  id: string;
  /** services: layers to add; links: directory links; info: text and links. */
  type: "services" | "links" | "info";
  title: string;
  summary?: string;
  paragraphs?: string[];
  links?: ToolkitLink[];
  layers?: ToolkitLayerRef[];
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
  /** Pins this instance to a window of its own instead of following the portal's (study layers). */
  when?: When;
  /**
   * Parameters the base doesn't model, by URL key. A feature's URL field keeps its value here; keys nobody
   * registered stay as they are so URLs round-trip.
   */
  extra?: Record<string, string>;
}

export interface ViewState {
  center: LonLat;
  zoom: number;
}

export interface AppState {
  view: ViewState;
  /** What every layer without a pin follows. A layer that shows one day or slot shows the one at its end. */
  when: When;
  basemap: string;
  /** Bottom → top draw order. */
  layers: LayerInstance[];
  /** uid of the layer the legend and tools focus on. */
  selected: string | null;
}
