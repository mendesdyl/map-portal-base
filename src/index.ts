// The public entry of the base. A portal imports from here and nowhere else.
export { startPortal, type Portal, type PortalOptions } from "./startPortal";

// The built-in parts, as features.
export { layerTools, type StandardLayerTool } from "./features/layerTools";
export { standardPanels, type StandardPanel } from "./features/standardPanels";
export { standardSources, type StandardSource } from "./features/standardSources";

// To write a feature.
export type { Feature, LayerTool, MapTool, PortalApi, ToolDef } from "./ui/registry";
export type { PanelCount, PanelDef, PanelElement } from "./ui/panels";
export type { IconName, IconShape } from "./ui/icons";
export type { AppContext, Shell } from "./ui/context";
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

// To draw tiles from a service of your own.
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
/** Puts a layer on top: `ctx.store.update((s) => addLayer(s, (id) => ctx.config.layers.get(id), id))`. */
export { addLayer, setWhen } from "./core/actions";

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
/** What one layer shows of a window, and whether it can do that length. */
export { layerWindow, shownWindow, type LayerWindow } from "./time/layerWindow";
/** Fills `{YYYY}`, `{start}`, `{days}` and the like in an address. */
export { fillTimeTokens } from "./time/template";
/** Its first and last epoch millisecond, for a service that asks for both. */
export { windowMillis } from "./time/calendar";

// The state and the config.
export type {
  AppState,
  Config,
  FeatureSource,
  IsoDate,
  IsoInstant,
  LayerConfig,
  LayerInstance,
  LayerSource,
  LonLat,
  SourceTraits,
  When,
} from "./core/types";
