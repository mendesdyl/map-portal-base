// The objects every UI component needs, passed down as the `ctx` property. One per portal: whatever a
// component must remember or tell another component goes through here, never through the page.
import type { Store } from "../core/store";
import type { AppState, Config } from "../core/types";
import type { MapApi } from "../map/createMap";
import type { ActiveSources } from "../services/activeSources";
import type { CartStore } from "../services/cart";
import type { CoverageIndex } from "../services/coverage";
import type { DownloadSettingsStore } from "../services/downloadSettings";
import type { LatestDates } from "../services/latestDates";
import type { NoticeState } from "../services/noticeState";
import type { Reporter } from "../services/report";
import type { Scope } from "../services/scope";
import type { ServiceKeys } from "../services/serviceKeys";
import type { SlotIndex } from "../services/slots";
import type { SnapshotClient } from "../services/snapshots";
import type { StatusBus, StatusMessage } from "../services/status";
import type { PortalStorages } from "../services/storage";
import type { TourState } from "../services/tourState";
import type { Registry } from "./registry";
import type { Display } from "./theme/display";

/** What other components ask of the shell (mp-app). */
export interface Shell {
  /** Id of the open panel, or null. */
  readonly open: string | null;
  /** Open a panel (null closes it). With `toggle`, asking for the open panel closes it. */
  openPanel(id: string | null, toggle?: boolean): Promise<void>;
  /** Close the drawer; the function returned opens it again as it was. */
  setAside(): () => void;
  /** The open drawer's box, or null when no drawer shows. */
  drawerElement(): HTMLElement | null;
}

export interface AppContext {
  config: Config;
  store: Store<AppState>;
  map: MapApi;
  /** What this portal's features brought. */
  registry: Registry;
  /** The portal's element (dialogs and windows go in it) and its lifetime. */
  scope: Scope;
  shell: Shell;
  /** The browser's storage, with this portal's own entry names. */
  storage: PortalStorages;
  status: StatusBus;
  /** Writes to the console what broke in a feature's part, without the user's keys. */
  report: Reporter;
  snapshots: SnapshotClient;
  latest: LatestDates;
  /** Which dates each layer has data for, over all its services. */
  coverage: CoverageIndex;
  /** Which service draws each layer right now. Use `active.cfgFor(cfg, inst)` before reading `source`. */
  active: ActiveSources;
  /** Available sub-daily slots per layer and day (snapshot); `noSlots` when unknown. */
  slots: SlotIndex;
  /** The user's own keys for services that need one. Never part of the URL state. */
  keys: ServiceKeys;
  /** The download cart, and the extent that downloads are cut to. */
  cart: CartStore;
  downloads: DownloadSettingsStore;
  notices: NoticeState;
  tour: TourState;
  /** Colours, surfaces and movement: what the user chose, else what the system asks for. */
  display: Display;
}

export type { StatusMessage };
