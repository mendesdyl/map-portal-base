// Layer factories, keyed by config `source.type`. Each milestone that adds a layer family registers
// a factory here (see src/map/CLAUDE.md). The map code never branches on layer ids.
import type BaseLayer from "ol/layer/Base";
import type {
  AppConfig,
  AppState,
  IsoDate,
  LayerConfig,
  LayerInstance,
  LayerSource,
  PaletteConfig,
} from "../core/types";
import type { ActiveSources } from "../services/activeSources";
import type { SnapshotClient } from "../services/snapshots";

export type TileHealth = "request" | "ok" | "fail";

export interface LayerContext {
  app: AppConfig;
  /** config.palettes, for the sources that paint their own pixels. */
  palettes?: readonly PaletteConfig[];
  /** Report load progress and errors to the status bar. */
  status: (msg: StatusMessage) => void;
  /** Remove the layer's busy/info messages once it has finished loading. */
  clearStatus?: (uid: string) => void;
  /**
   * A tile or image of layer `uid` was asked for ("request"), arrived ("ok") or failed ("fail"). Tiles
   * cancelled on purpose are not reported as failed. Decides when to move to the layer's next service;
   * `clearStatus` also tells it that nothing is pending.
   */
  health?: (uid: string, result: TileHealth) => void;
  /**
   * The URL to request for a layer: with the user's key when its service needs one (only to that service's
   * https hosts, see services/serviceKeys.ts). Undefined: the key is missing, so request nothing. Factories
   * call it on their final URLs as a method: `ctx.withKey ? ctx.withKey(cfg, url, inst.uid) : url`.
   */
  withKey?: (cfg: LayerConfig, url: string, uid: string) => string | undefined;
  /** Which service draws each layer; written by layerSync, read by the UI. */
  active?: ActiveSources;
  /** The service at `index` of a layer's chain is known to miss this day (services/coverage.ts). */
  lacks?: (cfg: LayerConfig, index: number, date: IsoDate) => boolean;
  /** The data files shipped with the site (latest dates, times of day, mirrored files). */
  snapshots: SnapshotClient;
}

export interface StatusMessage {
  level: "info" | "busy" | "error";
  text: string;
  /** Layer uid this message belongs to, so the UI can group or clear it. */
  uid?: string;
  /** Optional button. A message with an action stays until it is dismissed or the action is run. */
  action?: { label: string; run: () => void };
  /**
   * Set when the message means "this layer has no data for this date". These are not shown in the status
   * bar at the top: the no-data notice above the date bar renders them (with a jump to the last day).
   * `layerUid` names the layer instance when the message's own `uid` is a different key.
   */
  noData?: { layerId: string; date: string; time?: string | null; layerUid?: string };
}

export interface LayerHandle {
  layer: BaseLayer;
  /**
   * Called when the instance's style or the app date/time changes. Opacity, visibility and
   * z-order are applied by layerSync; update only handles what is specific to the source.
   */
  update(inst: LayerInstance, state: AppState): void;
  dispose?(): void;
}

export type LayerFactory = (
  cfg: LayerConfig,
  inst: LayerInstance,
  state: AppState,
  ctx: LayerContext,
) => LayerHandle;

const factories = new Map<LayerSource["type"], LayerFactory>();

export function registerLayerFactory(type: LayerSource["type"], factory: LayerFactory): void {
  factories.set(type, factory);
}

export function getLayerFactory(type: LayerSource["type"]): LayerFactory | undefined {
  return factories.get(type);
}
