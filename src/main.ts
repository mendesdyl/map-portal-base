// Bootstrap: load config, build state, create the map, mount the shell.
import "./theme.css";
import { loadConfig } from "./core/config";
import { panelMaxCss, panelMaxHeightCss, resolveUi, themeAttribute } from "./core/ui";
import { createStore } from "./core/store";
import { defaultState } from "./core/initialState";
import { createMap } from "./map/createMap";
import { initUserData } from "./map/userData";
import { createStatusBus } from "./services/status";
import { hasDate } from "./url/codec";
import {
  applyLatestDate,
  loadLatestDates,
  watchCoverageNotices,
  watchSubDailyTime,
} from "./services/latestDates";
import { createActiveSources } from "./services/activeSources";
import { loadCoverage } from "./services/coverage";
import { createSlotIndex } from "./services/slots";
import { createServiceKeys } from "./services/serviceKeys";
import { browserStorage } from "./services/flags";
import { createKeyGate } from "./map/keyGate";
import { startUrlSync, stateFromUrl } from "./services/urlSync";
import { createSnapshotClient } from "./services/snapshots";
import "./map/sources/index";
import "./ui/cw-app";
import "./ui/panels/index";
import type { CwApp } from "./ui/cw-app";
import type { AppContext } from "./ui/context";
import type { ServiceConfig } from "./core/types";
import { mountOverlays } from "./ui/overlays";

async function start(): Promise<void> {
  // Snapshots need only app.json (for their path), so latest.json is requested while the layer
  // files and the other config are still loading.
  let snapshots: ReturnType<typeof createSnapshotClient> | undefined;
  let latestP: ReturnType<typeof loadLatestDates> | undefined;
  let coverageP: ReturnType<typeof loadCoverage> | undefined;
  const config = await loadConfig(import.meta.env.BASE_URL, undefined, (app) => {
    snapshots = createSnapshotClient(import.meta.env.BASE_URL, app.snapshotsPath);
    latestP = loadLatestDates(snapshots);
    coverageP = loadCoverage(snapshots, latestP);
  });
  // Theme: "system" leaves CSS to follow prefers-color-scheme (live); dark/light force one.
  const ui = resolveUi(config.app);
  const forced = themeAttribute(ui.theme);
  document.documentElement.style.setProperty("--cw-panel-max", panelMaxCss(ui.maxPanelFraction));
  document.documentElement.style.setProperty(
    "--cw-panel-max-h",
    panelMaxHeightCss(ui.maxPanelHeightFraction),
  );
  if (forced) document.documentElement.dataset.theme = forced;
  if (!snapshots || !latestP || !coverageP) throw new Error("config loaded without app.json");
  const latest = await latestP;
  const coverage = await coverageP;
  const initial = stateFromUrl(window.location.search, defaultState(config), config);
  const store = createStore(applyLatestDate(initial, latest, hasDate(window.location.search), config));
  startUrlSync(store, config);
  const keys = createServiceKeys(browserStorage() as Storage | null, window);
  const status = createStatusBus(5, (text) => keys.redact(text, config.services));
  watchSubDailyTime(store, config, latest);
  const mapEl = document.getElementById("map");
  if (!mapEl) throw new Error("#map element missing");
  const active = createActiveSources();
  watchCoverageNotices(store, config, coverage, status, active);
  const askForKey = (service: ServiceConfig) =>
    void import("./ui/tools/cw-key-dialog").then((m) => m.openKeyDialog(keys, service));
  const { withKey } = createKeyGate({ config, store, keys, status, askForKey });
  const map = createMap(mapEl, config, store, {
    app: config.app,
    active,
    palettes: config.palettes,
    status: (m) => status.push(m),
    clearStatus: (uid) => status.clearFor(uid),
    withKey,
    lacks: coverage.lacks,
    snapshots,
  });
  // My data: the user's own layers (restored from localStorage) and the drop target on the map.
  initUserData(map, { config, status: (m) => status.push(m), clearStatus: (uid) => status.clearFor(uid) });
  const slots = createSlotIndex(snapshots, {
    lagMinutes: (id) => {
      const src = config.layers.get(id)?.source;
      return (src && "time" in src ? src.time?.lagMinutes : undefined) ?? 0;
    },
  });
  const ctx: AppContext = { config, store, map, status, snapshots, latest, coverage, active, slots, keys };
  const app = document.querySelector<CwApp>("cw-app");
  if (app) app.ctx = ctx;
  // Notices banner (with the first-visit tour prompt) and the guided tour load only when needed.
  mountOverlays(ctx, app);
  // Test and debugging hook (read-only use, see e2e/).
  (window as unknown as { __cw: AppContext }).__cw = ctx;
}

start().catch((e: unknown) => {
  console.error(e);
  document.body.insertAdjacentHTML(
    "beforeend",
    `<p role="alert" style="position:fixed;inset:40% 0 auto;text-align:center">The portal failed to start: ${String(
      (e as Error).message ?? e,
    ).replace(/</g, "&lt;")}</p>`,
  );
});
