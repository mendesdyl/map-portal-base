// The public entry of the base. A portal imports from here and nowhere else.
export { startPortal, type Portal, type PortalOptions } from "./startPortal";

// The built-in parts, as features.
export { layerTools, type StandardLayerTool } from "./features/layerTools";
export { standardPanels, type StandardPanel } from "./features/standardPanels";
export { standardSources, type StandardSource } from "./features/standardSources";

// To write a feature.
export type { Feature, LayerTool, MapTool, PortalApi, ToolDef } from "./ui/registry";
export type { PanelCount, PanelDef, PanelElement } from "./ui/panels";
export type { TimeControlDef, TimeControlElement } from "./ui/timeControl";
export type { IconName, IconShape } from "./ui/icons";
/** Write your own code against `PortalContext`. `AppContext` is what it gets: the same, and parts that are not public. */
export type { AppContext, PortalContext, Shell, StatusMessage } from "./ui/context";
export type { MapApi } from "./map/createMap";
export type { Store } from "./core/store";
export type { LayerContext, LayerFactory, LayerHandle } from "./map/registry";
/** For a layer that draws features from data it loads: keeps what `LayerHandle.dataAt` has to say. */
export { createLayerData, type DataAt, type LayerData, type Load } from "./map/layerData";
export type {
  FeatureAnswer,
  FeatureProvider,
  IdentifyProvider,
  IdentifyRequest,
  PointValue,
  ValueProvider,
} from "./map/identify";
export { whyNoAnswer } from "./services/request";
export type { HitFeature } from "./map/featureHits";
export type { Legend, LegendBuilder, LegendRequest } from "./services/legend";
export type { AvailabilityEnv, AvailabilityProvider } from "./services/availability";
export { prettyUnits, type LiveReader, type Reading } from "./services/featureLive";
export type { LiveRequest } from "./services/featurePopup";
export type { UrlField } from "./url/layerFields";
export { answerOf, failed, type Answer, type Failed } from "./core/answer";

// To draw something of your own.
/** What the map is drawn in: `fromLonLat(lonLat, viewProjection(ctx.app))` is where a place lies on it. */
export { viewProjection } from "./map/projection";
/** A layer of tiles whose colours stand for values: you say how to get a tile, it paints it in the palette. */
export {
  repaintedLayer,
  type Keyed,
  type RepaintedSpec,
  type TileRequest,
} from "./map/sources/repaintedTiles";
/** Loads a source's tiles from the middle of the view outwards, within the host's limit in app.json. */
export { focusTiles, type FocusOptions } from "./map/tileFocus";
/** Whether the browser lets us read an address: its host is marked `cors: true`, or it is on the site itself. */
export { isCorsHost } from "./core/config";

// To change the state, inside `ctx.store.update((s) => …)`. Many changes belong in one update.
/** Puts a layer on top: `ctx.store.update((s) => addLayer(s, (id) => ctx.config.layers.get(id), id))`. */
export { addLayer, setWhen } from "./core/actions";
export {
  clearLayers,
  moveLayer,
  removeLayers,
  setBasemap,
  setView,
  toggleLayer,
  updateLayer,
} from "./core/actions";

// To build a panel or a window in the portal's look, with Lit.
/** Base class of a panel's element: `ctx` is the portal, `watches()` says which changes of the state to draw again for. */
export { MpElement } from "./ui/base";
/** A movable window, a sheet in a narrow portal. Give it `ctx`, a `windowId`, a `heading` and content, and put it in `ctx.scope.root`. */
export { MpFloatWindow } from "./ui/mp-float-window";
export { icon } from "./ui/icons";
/** Glass, buttons and fields, for the `static styles` of an element that is not an MpElement. */
export { sharedStyles } from "./ui/styles";

// Time: the window that the layers follow, in days or in minutes. See src/time/CLAUDE.md.
export {
  clampWindow,
  dayWindow,
  daysOf,
  endDay,
  firstDay,
  hasDay,
  hasInstant,
  lengthText,
  minuteWindow,
  moveEnd,
  resizeWindow,
  sameWhen,
  shiftWindow,
  startOf,
  toDayWindow,
  toMinuteWindow,
  whenText,
} from "./time/window";
/** Fills `{YYYY}`, `{start}`, `{days}` and the like in an address. */
export { fillTimeTokens } from "./time/template";
/** Its first and last epoch millisecond, for a service that asks for both. */
export { windowMillis } from "./time/calendar";

// The state and the config.
export type {
  AppConfig,
  AppState,
  Config,
  Extent4326,
  FeatureSource,
  IsoDate,
  IsoInstant,
  LayerConfig,
  LayerInstance,
  LayerSource,
  LonLat,
  OwnAppFields,
  OwnLayerFields,
  ProjectionCode,
  SourceTraits,
  Tiling,
  ViewState,
  When,
} from "./core/types";
