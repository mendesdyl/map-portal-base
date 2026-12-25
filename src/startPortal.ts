// Starts one portal in one element: loads its config, builds its state, and puts the map and the shell in it.
// Everything a portal has hangs on what is made here, so several can live on a page and each can be removed.
import "./theme.css";
import { loadConfig } from "./core/config";
import { defaultState } from "./core/initialState";
import { createStore } from "./core/store";
import type { ServiceConfig } from "./core/types";
import { panelMaxCss, panelMaxHeightCss, resolveUi, themeAttribute } from "./core/ui";
import { createMap } from "./map/createMap";
import { createKeyGate } from "./map/keyGate";
import { initUserData } from "./map/userData";
import { createActiveSources } from "./services/activeSources";
import { createCart } from "./services/cart";
import { loadCoverage } from "./services/coverage";
import { createDownloadSettings } from "./services/downloadSettings";
import {
  applyLatestDate,
  loadLatestDates,
  watchCoverageNotices,
  watchSubDailyTime,
} from "./services/latestDates";
import { createNoticeState } from "./services/noticeState";
import { createScope, PORTAL_ATTRIBUTE } from "./services/scope";
import { createServiceKeys, SERVICE_KEYS_ENTRY } from "./services/serviceKeys";
import { createSlotIndex } from "./services/slots";
import { createSnapshotClient } from "./services/snapshots";
import { createStatusBus } from "./services/status";
import { openStorages } from "./services/storage";
import { createTourState } from "./services/tourState";
import { startUrlSync, stateFromUrl } from "./services/urlSync";
import type { AppContext } from "./ui/context";
import { MpApp } from "./ui/mp-app";
import { mountOverlays } from "./ui/overlays";
import { createRegistry, type Feature } from "./ui/registry";
import { startTips } from "./ui/tooltip";
import { hasDate } from "./url/codec";

export interface PortalOptions {
  /** The element the portal goes in. It fills it, so give it a size. What is in it already stays. */
  mount: HTMLElement;
  /** Address of the folder with app.json. Snapshots are looked up from the folder above it. */
  configUrl: string;
  /** What the portal is made of, the base's own features included. */
  features: readonly Feature[];
  /**
   * Tells portals on one page apart: it prefixes what is kept in the browser, and the ids of elements. One
   * portal can do without. Letters, digits, "-" and "_".
   */
  id?: string;
  /** Read the state from the page's address and keep it there. Only one portal on a page can. Default true. */
  urlSync?: boolean;
}

export interface Portal {
  /** The portal's parts, as its features see them. */
  readonly ctx: AppContext;
  /** Takes the portal off the page and stops everything it does. A second call does nothing. */
  dispose(): void;
}

const URL_ATTRIBUTE = "data-mp-url";

/** The portal's element with its map in it. Fails when another portal has the id or the address. */
function createRoot({ mount, id = "", urlSync = true }: PortalOptions) {
  const page = mount.ownerDocument;
  if (!/^[\w-]*$/.test(id))
    throw new Error(`the portal id "${id}" may only have letters, digits, "-" and "_"`);
  if (page.querySelector(`[${PORTAL_ATTRIBUTE}="${id}"]`))
    throw new Error(id ? `there is a portal "${id}" on this page` : "a second portal on a page needs an id");
  if (urlSync && page.querySelector(`[${URL_ATTRIBUTE}]`))
    throw new Error("another portal keeps its state in the address: start this one with urlSync: false");
  const root = page.createElement("div");
  root.className = "mp-portal";
  root.setAttribute(PORTAL_ATTRIBUTE, id);
  root.toggleAttribute(URL_ATTRIBUTE, urlSync);
  const mapEl = page.createElement("div");
  mapEl.className = "mp-map";
  mapEl.id = id ? `${id}-map` : "map";
  mapEl.tabIndex = 0;
  mapEl.setAttribute("role", "region");
  mapEl.setAttribute("aria-label", "Map. Use arrow keys to pan, plus and minus to zoom.");
  root.append(mapEl);
  return { root, mapEl };
}

export async function startPortal(options: PortalOptions): Promise<Portal> {
  const { mount, id = "", urlSync = true } = options;
  const registry = createRegistry(options.features); // first: a mistake here must not leave half a portal
  const { root, mapEl } = createRoot(options);
  const abort = new AbortController();
  /** Undone last to first, so nothing is taken away from under something that still uses it. */
  const undo: (() => void)[] = [() => root.remove(), () => abort.abort()];
  const dispose = () => {
    for (let fn = undo.pop(); fn; fn = undo.pop()) fn();
  };
  mount.append(root);

  try {
    const configUrl = new URL(options.configUrl.replace(/\/?$/, "/"), mount.ownerDocument.baseURI).href;
    // Snapshots need only app.json (for their path), so latest.json is requested while the layer
    // files and the other config are still loading.
    let early:
      | {
          snapshots: ReturnType<typeof createSnapshotClient>;
          latest: ReturnType<typeof loadLatestDates>;
          coverage: ReturnType<typeof loadCoverage>;
        }
      | undefined;
    const config = await loadConfig(configUrl, undefined, (app) => {
      const snapshots = createSnapshotClient(new URL("..", configUrl).href, app.snapshotsPath);
      const latest = loadLatestDates(snapshots);
      early = { snapshots, latest, coverage: loadCoverage(snapshots, latest) };
    });
    if (!early) throw new Error("config loaded without app.json");
    const { snapshots } = early;
    const latest = await early.latest;
    const coverage = await early.coverage;

    // Theme: "system" leaves CSS to follow prefers-color-scheme (live); dark/light force one.
    const ui = resolveUi(config.app);
    const forced = themeAttribute(ui.theme);
    root.style.setProperty("--mp-panel-max", panelMaxCss(ui.maxPanelFraction));
    root.style.setProperty("--mp-panel-max-h", panelMaxHeightCss(ui.maxPanelHeightFraction));
    if (forced) root.dataset["theme"] = forced;

    const scope = createScope(root, abort.signal);
    const storage = openStorages(id);
    const search = urlSync ? window.location.search : "";
    const fields = registry.urlFields();
    const initial = stateFromUrl(search, defaultState(config), config, undefined, fields);
    const store = createStore(applyLatestDate(initial, latest, hasDate(search), config));
    if (urlSync) undo.push(startUrlSync(store, config, { fields }));

    const keys = createServiceKeys(storage.local, window, storage.local?.nameOf(SERVICE_KEYS_ENTRY));
    undo.push(() => keys.dispose());
    const status = createStatusBus(5, (text) => keys.redact(text, config.services));
    const active = createActiveSources();
    undo.push(watchSubDailyTime(store, config, latest));
    undo.push(watchCoverageNotices(store, config, coverage, status, active));

    // The key dialog and the tools get the whole context, which is complete before the first layer asks.
    const askForKey = (service: ServiceConfig) =>
      void import("./ui/tools/mp-key-dialog").then((m) => m.openKeyDialog(ctx, service));
    const gate = createKeyGate({ config, store, keys, status, askForKey });
    undo.push(() => gate.dispose());
    const say = {
      status: status.push,
      clearStatus: status.clearFor,
    };
    const map = createMap(
      mapEl,
      config,
      store,
      {
        app: config.app,
        factory: registry.factory,
        pools: new Map(),
        active,
        palettes: config.palettes,
        ...say,
        withKey: gate.withKey,
        lacks: coverage.lacks,
        snapshots,
      },
      scope,
    );
    undo.push(() => map.destroy());
    // My data: the user's own layers (kept in the browser) and the drop target on the map.
    initUserData(map, { config, ...say, storage: storage.local });

    const slots = createSlotIndex(snapshots, {
      lagMinutes: (layerId) => {
        const src = config.layers.get(layerId)?.source;
        return (src && "time" in src ? src.time?.lagMinutes : undefined) ?? 0;
      },
    });
    const app = new MpApp();
    const ctx: AppContext = {
      config,
      store,
      map,
      registry,
      scope,
      shell: app,
      storage,
      status,
      snapshots,
      latest,
      coverage,
      active,
      slots,
      keys,
      cart: createCart(storage.session),
      downloads: createDownloadSettings(),
      notices: createNoticeState(storage.local),
      tour: createTourState(storage.local),
    };
    startTips(scope, id ? `${id}-unit-tip` : "mp-unit-tip");
    app.ctx = ctx;
    root.append(app);
    undo.push(() => app.remove());
    // Notices banner (with the first-visit tour prompt) and the guided tour load only when needed.
    undo.push(mountOverlays(ctx, app));
    return { ctx, dispose };
  } catch (e) {
    dispose();
    throw e;
  }
}
