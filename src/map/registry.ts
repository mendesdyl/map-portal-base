// The contract between the map and a layer factory: one factory per config `source.type`, which a feature
// brings through PortalApi.source (see src/map/CLAUDE.md). The map code never branches on layer ids.
import type BaseLayer from "ol/layer/Base";
import type { AppConfig, LayerConfig, LayerInstance, PaletteConfig, When } from "../core/types";
import type { ActiveSources } from "../services/activeSources";
import type { SnapshotClient } from "../services/snapshots";
import type { StatusMessage } from "../services/status";
import type { Turns } from "../services/turns";
import type { DataAt } from "./layerData";
import type { TilePools } from "./tileFocus";

/** "missing" is a failed tile that the service says it does not have; "fail" is every other failure. */
export type TileHealth = "request" | "ok" | "fail" | "missing";

export interface LayerContext {
  app: AppConfig;
  /** The factory of a source type, or undefined when no feature of this portal brings one. */
  factory: (type: string) => LayerFactory | undefined;
  /** This portal's queues for hosts that take only a few requests at a time (see tileFocus.ts). */
  pools: TilePools;
  /** This portal's account of the servers that failed, so that their layers together do not ask too often (see areaLoads.ts). */
  turns?: Turns;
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
  health?: (uid: string, result: TileHealth, why?: string) => void;
  /**
   * The URL to request for a layer: with the user's key when its service needs one (only to that service's
   * https hosts, see services/serviceKeys.ts). Undefined: the key is missing, so request nothing. Factories
   * call it on their final URLs as a method: `ctx.withKey ? ctx.withKey(cfg, url, inst.uid) : url`.
   */
  withKey?: (cfg: LayerConfig, url: string, uid: string) => string | undefined;
  /** Which service draws each layer; written by layerSync, read by the UI. */
  active?: ActiveSources;
  /** The service at `index` of a layer's chain is known to miss this window (services/coverage.ts). */
  lacks?: (cfg: LayerConfig, index: number, when: When, at: Date) => boolean;
  /** The data files shipped with the site (latest dates, times of day, mirrored files). */
  snapshots: SnapshotClient;
}

export interface LayerHandle {
  layer: BaseLayer;
  /**
   * Called when the instance's style or the window it shows changes. Opacity, visibility and
   * z-order are applied by layerSync; update only handles what is specific to the source.
   */
  update(inst: LayerInstance, when: When): void;
  /**
   * For a layer that draws features from data it loads: whether that data is there at a place (a coordinate of the
   * map). A click asks it before it says "nothing here". Give back nothing when it is there, `failed(why)` when it
   * could not be loaded or only a part came, `{ kind: "unknown" }` when it came and does not say what there is (a file
   * that only links to other files), and while it loads a promise of one of the three; throwing is a failure too. For
   * data that loads by area, `createLayerData()` keeps the account. When the data is always there, give
   * `() => undefined`. A layer without this counts as `unknown` where nothing of it is drawn: a click shows what is
   * drawn, and else leaves the layer out of "Nothing here". That is right for pictures.
   */
  dataAt?: DataAt;
  dispose?(): void;
}

/**
 * `when` is what this layer shows, of its own window when it is pinned and else of the portal's: the day or the slot
 * at the end, or a window of a length that its `time.window` accepts (see time/layerWindow.ts). Use it as it is.
 */
export type LayerFactory = (
  cfg: LayerConfig,
  inst: LayerInstance,
  when: When,
  ctx: LayerContext,
) => LayerHandle;
