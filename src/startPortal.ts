// Starts one portal in one element: loads its config, builds its state, and puts the map and the shell in it.
// Everything a portal has hangs on what is made here, so several can live on a page and each can be removed.
import "./theme.css";
import { runAll } from "./core/cleanup";
import { fetchJson, loadConfig } from "./core/config";
import { defaultState } from "./core/initialState";
import { lookTokens } from "./core/look";
import { createStore } from "./core/store";
import type { ServiceConfig } from "./core/types";
import { panelMaxCss, panelMaxHeightCss, resolveUi } from "./core/ui";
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
import { createReporter } from "./services/report";
import { REQUEST_LIMIT_MS, within } from "./services/request";
import { createScope, PORTAL_ATTRIBUTE } from "./services/scope";
import { createServiceKeys, SERVICE_KEYS_ENTRY } from "./services/serviceKeys";
import { createSlotIndex } from "./services/slots";
import { createSnapshotClient } from "./services/snapshots";
import { createStatusBus } from "./services/status";
import { openStorages } from "./services/storage";
import { createTourState } from "./services/tourState";
import { createTurns } from "./services/turns";
import { startUrlSync, stateFromUrl } from "./services/urlSync";
import { watchWindowLengths } from "./services/windowNotices";
import type { AppContext } from "./ui/context";
import { MpApp } from "./ui/mp-app";
import { mountOverlays } from "./ui/overlays";
import { createRegistry, type Feature } from "./ui/registry";
import { createDisplay } from "./ui/theme/display";
import { startTips } from "./ui/tooltip";
import { hasDate } from "./url/codec";

export interface PortalOptions {
  /**
   * The element the portal goes in. It must be in the page (not in a shadow root, where the portal's styles do
   * not reach). The portal fills it, so give it a size: its layout follows that size, from 320 px wide. What is
   * in the element already stays.
   */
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
  /**
   * Aborting takes the portal away at once, like `dispose()`: while it starts, which then rejects with the
   * reason of the signal, and afterwards.
   */
  signal?: AbortSignal;
}

export interface Portal {
  /** The portal's parts, as its features see them. */
  readonly ctx: AppContext;
  /**
   * Takes the portal off the page and stops everything it does. A second call does nothing. When a part cannot
   * clean up, the rest still goes, and then this throws an AggregateError with what went wrong.
   */
  dispose(): void;
}

const URL_ATTRIBUTE = "data-mp-url";

/** Fails when a portal other than `own` has the id or the address. */
function refuseTaken({ mount, id = "", urlSync = true }: PortalOptions, own?: Element): void {
  const others = (selector: string) =>
    [...mount.ownerDocument.querySelectorAll(selector)].some((root) => root !== own);
  if (others(`[${PORTAL_ATTRIBUTE}="${id}"]`))
    throw new Error(id ? `there is a portal "${id}" on this page` : "a second portal on a page needs an id");
  if (urlSync && others(`[${URL_ATTRIBUTE}]`))
    throw new Error("another portal keeps its state in the address: start this one with urlSync: false");
}

/** The portal's element with its map in it. */
function createRoot(options: PortalOptions) {
  const { mount, id = "", urlSync = true } = options;
  // From plain JavaScript, or a `querySelector(…)!` that found nothing.
  if (!(mount as HTMLElement | null))
    throw new Error("mount is missing: give the element the portal goes in");
  const page = mount.ownerDocument;
  if (!page.contains(mount)) throw new Error("the mount element is not in the page");
  if (!/^[\w-]*$/.test(id))
    throw new Error(`the portal id "${id}" may only have letters, digits, "-" and "_"`);
  refuseTaken(options);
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

/** A config file, within the time any service gets. */
async function getConfigFile(url: string, signal: AbortSignal): Promise<unknown> {
  try {
    return await within(REQUEST_LIMIT_MS, signal, (s) => fetchJson(url, s));
  } catch (e) {
    if ((e as Error | undefined)?.name !== "TimeoutError") throw e;
    throw new Error(`Failed to load ${url}: ${(e as Error).message}`, { cause: e });
  }
}

export async function startPortal(options: PortalOptions): Promise<Portal> {
  const { mount, id = "", urlSync = true, signal } = options;
  signal?.throwIfAborted();
  let clean = (text: string) => text;
  const report = createReporter((text) => clean(text));
  const registry = createRegistry(options.features, report); // first: a mistake here must not leave half a portal
  const { root, mapEl } = createRoot(options);
  const abort = new AbortController();
  /** Undone last to first, so nothing is taken away from under something that still uses it. */
  const undo: (() => void)[] = [() => root.remove(), () => abort.abort()];
  const dispose = () => runAll(undo.splice(0).reverse());
  /** For when nobody is there to catch what `dispose()` throws, or something more important is on its way. */
  const stop = () => {
    try {
      dispose();
    } catch (e) {
      report(`Cleaning up the portal${id && ` "${id}"`}`, e);
    }
  };
  signal?.addEventListener("abort", stop, { once: true, signal: abort.signal });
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
    const get = (url: string) => getConfigFile(url, abort.signal);
    const config = await loadConfig(configUrl, get, (app) => {
      const snapshots = createSnapshotClient(new URL("..", configUrl).href, app.snapshotsPath, (url) =>
        fetch(url, { signal: abort.signal }),
      );
      // The portal can do without these, so it does not wait for them longer than for a service.
      const soon = <T>(work: Promise<T | null>) =>
        within(REQUEST_LIMIT_MS, abort.signal, () => work).catch(() => null);
      const latest = loadLatestDates({ latest: () => soon(snapshots.latest()) });
      const coverage = loadCoverage({ json: (file) => soon(snapshots.json(file)) }, latest);
      early = { snapshots, latest, coverage };
    });
    if (!early) throw new Error("config loaded without app.json");
    const { snapshots } = early;
    const latest = await early.latest;
    const coverage = await early.coverage;
    // The page may have moved on meanwhile. From here on nothing waits, so one look is enough.
    if (!root.isConnected)
      throw new Error("the portal's element left the page while the portal was starting");
    // Or it was away for a while, and another portal started in that time.
    refuseTaken(options, root);

    const ui = resolveUi(config.app);
    root.style.setProperty("--mp-panel-max", panelMaxCss(ui.maxPanelFraction));
    root.style.setProperty("--mp-panel-max-h", panelMaxHeightCss(ui.maxPanelHeightFraction));
    for (const [name, value] of Object.entries(lookTokens(config.app.ui?.look)))
      root.style.setProperty(name, value);

    const scope = createScope(root, abort.signal);
    const storage = openStorages(id);
    const display = createDisplay(root, storage.local, ui.theme);
    undo.push(() => display.dispose());
    // Before a part of a feature runs: what it does wrong must not bring a key into the console.
    const keys = createServiceKeys(storage.local, window, storage.local?.nameOf(SERVICE_KEYS_ENTRY));
    undo.push(() => keys.dispose());
    clean = (text) => keys.redact(text, config.services);
    const search = urlSync ? window.location.search : "";
    const fields = registry.urlFields();
    const initial = stateFromUrl(search, defaultState(config), config, undefined, fields);
    // Whoever changes the state cannot answer for all who follow it, and thrown there an error would reach the console
    // as it is, with the address it quotes.
    const listenerBroke = (e: unknown) => report("Something that follows the portal's state", e);
    const store = createStore(applyLatestDate(initial, latest, hasDate(search), config), listenerBroke);
    if (urlSync) undo.push(startUrlSync(store, config, { fields }));

    const status = createStatusBus(5, clean);
    const active = createActiveSources();
    undo.push(watchSubDailyTime(store, config, latest));

    // The key dialog and the tools get the whole context, which is complete before the first layer asks.
    const askForKey = (service: ServiceConfig) =>
      void import("./ui/tools/mp-key-dialog").then((m) => m.openKeyDialog(ctx, service));
    const gate = createKeyGate({ config, store, keys, status, askForKey });
    undo.push(() => gate.dispose());
    /** For all that asks for data on the map. */
    const say = {
      status: status.push,
      clearStatus: status.clearFor,
      turns: createTurns(),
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
      () => display.now().motion === "still",
    );
    undo.push(() => map.destroy());
    // After the map: they speak about what it has drawn.
    undo.push(watchCoverageNotices(store, config, coverage, status, active));
    undo.push(watchWindowLengths(store, config, status, active));
    // My data: the user's own layers (kept in the browser) and the drop target on the map.
    initUserData(map, {
      config,
      ...say,
      storage: storage.local,
      onError: (e) => report("Something that follows My data", e),
    });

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
      report,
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
      display,
    };
    startTips(scope, id ? `${id}-unit-tip` : "mp-unit-tip");
    app.ctx = ctx;
    root.append(app);
    undo.push(() => app.remove());
    // Notices banner (with the first-visit tour prompt) and the guided tour load only when needed.
    undo.push(mountOverlays(ctx, app));
    return { ctx, dispose };
  } catch (e) {
    stop();
    throw signal?.aborted ? signal.reason : e;
  }
}
