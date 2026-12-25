// Keeps the address bar in step with the store, and the store with Back/Forward.
// Layer, date and basemap changes push a history entry (so Back undoes them); view moves only
// replace the current entry. Writes are debounced so dragging a slider doesn't flood history.
import type { Store } from "../core/store";
import type { AppState, Config } from "../core/types";
import { latestDate, nowTimeUtc, todayUtc } from "../core/dates";
import { legacyIndex } from "../core/config";
import { snapStateTime } from "../core/steps";
import { decodeState, encodeState, hasState, reconcileUids, type CodecContext } from "../url/codec";
import type { UrlField } from "../url/layerFields";

export interface UrlSyncOptions {
  delayMs?: number;
  win?: Window;
  /** The per-layer fields of this portal. Default: the built-in ones. */
  fields?: readonly UrlField[];
}

export function codecContext(config: Config, now = new Date(), fields?: readonly UrlField[]): CodecContext {
  return {
    config,
    ...(fields ? { fields } : {}),
    legacy: legacyIndex(config),
    today: latestDate(now),
    // The time cap only applies when the latest date is the UTC date (not the user's earlier local day).
    nowTime: latestDate(now) === todayUtc(now) ? nowTimeUtc(now) : undefined,
  };
}

/** Initial state: the URL's, over the defaults; or the defaults (with a featured layer) when it has none. */
export function stateFromUrl(
  search: string,
  defaults: AppState,
  config: Config,
  now = new Date(),
  fields?: readonly UrlField[],
): AppState {
  if (!hasState(search)) return defaults;
  const decoded = decodeState(
    search,
    { ...defaults, layers: [], selected: null },
    codecContext(config, now, fields),
  );
  return snapStateTime(decoded, config, now);
}

export function startUrlSync(store: Store<AppState>, config: Config, opts: UrlSyncOptions = {}): () => void {
  const win = opts.win ?? window;
  const delay = opts.delayMs ?? 250;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let pendingPush = false;
  let restoring = false;
  const { fields } = opts;
  let written = encodeState(store.get(), config, fields);

  // Normalize the URL we started from (legacy keys become modern ones) without adding history.
  if (win.location.search !== written) win.history.replaceState(win.history.state, "", url(win, written));

  const flush = () => {
    timer = null;
    const q = encodeState(store.get(), config, fields);
    if (q !== written) {
      if (pendingPush) win.history.pushState(null, "", url(win, q));
      else win.history.replaceState(win.history.state, "", url(win, q));
      written = q;
    }
    pendingPush = false;
  };

  const unsub = store.subscribe((next, prev) => {
    if (restoring) return;
    const significant =
      next.layers !== prev.layers ||
      next.date !== prev.date ||
      next.time !== prev.time ||
      next.dateEnd !== prev.dateEnd ||
      next.basemap !== prev.basemap;
    if (!significant && next.view === prev.view) return;
    pendingPush ||= significant;
    if (timer) clearTimeout(timer);
    timer = setTimeout(flush, delay);
  });

  const onPop = () => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
      pendingPush = false;
    }
    const cur = store.get();
    const decoded = decodeState(
      win.location.search,
      { ...cur, layers: [], selected: null },
      codecContext(config, undefined, fields),
    );
    const layers = reconcileUids(cur.layers, decoded.layers);
    const selected = layers.some((l) => l.uid === cur.selected) ? cur.selected : (layers.at(-1)?.uid ?? null);
    restoring = true;
    store.update(() => snapStateTime({ ...decoded, layers, selected }, config));
    restoring = false;
    written = win.location.search;
  };
  win.addEventListener("popstate", onPop);

  return () => {
    unsub();
    if (timer) clearTimeout(timer);
    win.removeEventListener("popstate", onPop);
  };
}

function url(win: Window, search: string): string {
  return `${win.location.pathname}${search}${win.location.hash}`;
}
