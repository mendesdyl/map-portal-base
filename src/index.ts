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
export type {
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
export { answerOf, failed, type Answer } from "./core/answer";
export type {
  AppState,
  Config,
  FeatureSource,
  LayerConfig,
  LayerInstance,
  LayerSource,
  LonLat,
  SourceTraits,
} from "./core/types";
