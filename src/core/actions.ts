// Pure state transitions. Every change the UI, URL or map makes goes through one of these,
// so behaviour is testable without a DOM. Each returns the same object when nothing changes.
import { clampDate, clampDateTime } from "./dates";
import type { AppState, IsoDate, IsoTime, LayerConfig, LayerInstance, ViewState } from "./types";

export type LayerLookup = (id: string) => LayerConfig | undefined;

/** Shared by the page: it only keeps ids apart, and a layer's uid never leaves its portal. */
let uidCounter = 0;
export function newUid(): string {
  uidCounter += 1;
  return `l${uidCounter.toString(36)}`;
}

export function makeInstance(
  id: string,
  init: Partial<Omit<LayerInstance, "uid" | "id">> = {},
): LayerInstance {
  return { uid: newUid(), id, opacity: 1, visible: true, ...init };
}

/**
 * Add a layer on top. Removes other layers in the same exclusive group (radio behaviour).
 * Adding a layer id that is already active (and not date-pinned) just selects it.
 */
export function addLayer(
  s: AppState,
  lookup: LayerLookup,
  id: string,
  init: Partial<Omit<LayerInstance, "uid" | "id">> = {},
): AppState {
  const cfg = lookup(id);
  if (!cfg) return s;
  const existing = s.layers.find((l) => l.id === id && !l.date && !init.date);
  if (existing) return s.selected === existing.uid ? s : { ...s, selected: existing.uid };
  const group = cfg.exclusiveGroup;
  const kept = group ? s.layers.filter((l) => lookup(l.id)?.exclusiveGroup !== group) : s.layers;
  const inst = makeInstance(id, init);
  return { ...s, layers: [...kept, inst], selected: inst.uid };
}

/** Toggle: remove every non-pinned instance of id, or add one. */
export function toggleLayer(s: AppState, lookup: LayerLookup, id: string): AppState {
  const live = s.layers.filter((l) => l.id === id && !l.date);
  if (live.length)
    return removeLayers(
      s,
      live.map((l) => l.uid),
    );
  return addLayer(s, lookup, id);
}

export function removeLayers(s: AppState, uids: string[]): AppState {
  const drop = new Set(uids);
  const layers = s.layers.filter((l) => !drop.has(l.uid));
  if (layers.length === s.layers.length) return s;
  const selected = s.selected && drop.has(s.selected) ? (layers.at(-1)?.uid ?? null) : s.selected;
  return { ...s, layers, selected };
}

export function clearLayers(s: AppState): AppState {
  return s.layers.length ? { ...s, layers: [], selected: null } : s;
}

export function updateLayer(
  s: AppState,
  uid: string,
  patch: Partial<Omit<LayerInstance, "uid" | "id">>,
): AppState {
  let changed = false;
  const layers = s.layers.map((l) => {
    if (l.uid !== uid) return l;
    changed = true;
    return { ...l, ...patch };
  });
  return changed ? { ...s, layers } : s;
}

/** Move a layer to a new index in draw order (0 = bottom). */
export function moveLayer(s: AppState, uid: string, toIndex: number): AppState {
  const from = s.layers.findIndex((l) => l.uid === uid);
  if (from < 0) return s;
  const to = Math.max(0, Math.min(s.layers.length - 1, toIndex));
  if (to === from) return s;
  const layers = [...s.layers];
  const [item] = layers.splice(from, 1) as [LayerInstance];
  layers.splice(to, 0, item);
  return { ...s, layers };
}

/** Study layer: copy an instance's style, pinned to a date (default: the current app date). */
export function cloneAtDate(s: AppState, uid: string, date: IsoDate = s.date): AppState {
  const src = s.layers.find((l) => l.uid === uid);
  if (!src) return s;
  const twin = s.layers.find((l) => l.id === src.id && l.date === date);
  if (twin) return s.selected === twin.uid ? s : { ...s, selected: twin.uid };
  const { uid: _u, ...rest } = src;
  const inst: LayerInstance = { ...rest, uid: newUid(), date };
  return { ...s, layers: [...s.layers, inst], selected: inst.uid };
}

export function selectLayer(s: AppState, uid: string | null): AppState {
  return s.selected === uid ? s : { ...s, selected: uid };
}

/** Set the app date. Dates and times later than `now` (UTC) are clamped to now. */
export function setDate(
  s: AppState,
  rawDate: IsoDate,
  rawTime: IsoTime | null = s.time,
  now: Date = new Date(),
): AppState {
  const { date, time } = clampDateTime(rawDate, rawTime, now);
  if (s.date === date && s.time === time) return s;
  const dateEnd = s.dateEnd && s.dateEnd < date ? null : s.dateEnd;
  return { ...s, date, time, dateEnd };
}

/** Set the range end: not before the start date, not after today (UTC). */
export function setDateEnd(s: AppState, dateEnd: IsoDate | null, now: Date = new Date()): AppState {
  const capped = dateEnd && clampDate(dateEnd, now);
  const end = capped && capped < s.date ? s.date : capped;
  return s.dateEnd === end ? s : { ...s, dateEnd: end };
}

export function setView(s: AppState, view: ViewState): AppState {
  const same =
    Math.abs(s.view.center[0] - view.center[0]) < 1e-9 &&
    Math.abs(s.view.center[1] - view.center[1]) < 1e-9 &&
    Math.abs(s.view.zoom - view.zoom) < 1e-9;
  return same ? s : { ...s, view };
}

export function setBasemap(s: AppState, basemap: string): AppState {
  return s.basemap === basemap ? s : { ...s, basemap };
}
