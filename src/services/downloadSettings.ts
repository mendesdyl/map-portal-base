// Where downloads take their extent from: global, the current map view, or a drawn rectangle. Kept out of the
// URL and out of storage: it is a request preference, not a view of the map.
import type { Extent4326 } from "../core/types";
import { GLOBAL_EXTENT, normalizeExtent, type ExtentMode } from "./dataAccess";

export interface DownloadSettings {
  mode: ExtentMode;
  /** The drawn (or typed) rectangle, shown on the map while set. */
  box: Extent4326 | null;
}

export interface DownloadSettingsStore {
  get(): DownloadSettings;
  setMode(mode: ExtentMode): void;
  /** Setting a box also switches to "box" mode; null clears it and goes back to global. */
  setBox(box: Extent4326 | null): void;
  subscribe(fn: (s: DownloadSettings) => void): () => void;
}

export function createDownloadSettings(): DownloadSettingsStore {
  let s: DownloadSettings = { mode: "global", box: null };
  const fns = new Set<(s: DownloadSettings) => void>();
  const set = (next: DownloadSettings) => {
    s = next;
    fns.forEach((f) => f(s));
  };
  return {
    get: () => s,
    setMode: (mode) => set({ ...s, mode }),
    setBox: (box) => set(box ? { mode: "box", box: normalizeExtent(box) } : { mode: "global", box: null }),
    subscribe(fn) {
      fns.add(fn);
      return () => fns.delete(fn);
    },
  };
}

/** The extent to request. A "box" setting with no box yet falls back to the view. */
export function resolveExtent(s: DownloadSettings, view: Extent4326 | null): Extent4326 {
  if (s.mode === "global") return [...GLOBAL_EXTENT];
  if (s.mode === "box" && s.box) return s.box;
  return view ? normalizeExtent(view) : [...GLOBAL_EXTENT];
}
