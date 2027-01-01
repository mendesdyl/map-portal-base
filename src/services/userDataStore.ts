// The user's own layers: files they dropped, URLs they added, and what they drew. Kept apart from AppState
// on purpose: AppState is what the URL codec writes to the address bar, and a layer's data (a CSV's rows,
// a drawing) cannot go in a link. It is saved to localStorage instead, in this browser only.
import { createStore, type Store } from "../core/store";
import type { UserFeature, UserFeatureCollection } from "./userData";

export type UserLayerKind = "geojson" | "arcgis-features" | "arcgis-tiles" | "arcgis-image";

export interface UserLayer {
  id: string;
  title: string;
  kind: UserLayerKind;
  visible: boolean;
  /** File and drawn layers keep their data here. */
  data?: UserFeatureCollection;
  /** Remote layers keep the service URL (and layer id) and are read again on load. */
  url?: string;
  layerId?: number;
  /** The layer holding what the user drew with the drawing tools (there is at most one). */
  drawn?: boolean;
  /** A short description for the list ("42 points", "MapServer"). */
  note?: string;
  /** Set when the data was too big to save: it works now but will be gone after a reload. */
  notSaved?: boolean;
}

export interface UserDataState {
  layers: UserLayer[];
}

export const STORAGE_KEY = "mp.userdata.v1";
export const DRAWN_ID = "drawn";
export const DRAWN_TITLE = "My drawing";

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const KINDS: readonly UserLayerKind[] = ["geojson", "arcgis-features", "arcgis-tiles", "arcgis-image"];

/** Read saved layers; anything malformed is dropped (a hand-edited or old value must never break start-up). */
export function loadLayers(storage: StorageLike | null): UserLayer[] {
  try {
    const raw = storage?.getItem(STORAGE_KEY);
    if (!raw) return [];
    const doc = JSON.parse(raw) as { layers?: unknown };
    if (!Array.isArray(doc.layers)) return [];
    return doc.layers.filter((l): l is UserLayer => {
      const o = l as UserLayer;
      return (
        o &&
        typeof o.id === "string" &&
        typeof o.title === "string" &&
        KINDS.includes(o.kind) &&
        (o.kind === "geojson" ? o.data?.type === "FeatureCollection" : typeof o.url === "string")
      );
    });
  } catch {
    return [];
  }
}

/** Which layers fit in `maxBytes` of storage (drawn data first, then in order); the rest are not saved. */
export function selectForStorage(
  layers: UserLayer[],
  maxBytes: number,
): { keep: UserLayer[]; dropped: string[] } {
  const order = [...layers].sort((a, b) => Number(Boolean(b.drawn)) - Number(Boolean(a.drawn)));
  let used = 0;
  const keepIds = new Set<string>();
  const dropped: string[] = [];
  for (const l of order) {
    const size = JSON.stringify(l).length;
    if (used + size <= maxBytes) {
      used += size;
      keepIds.add(l.id);
    } else dropped.push(l.id);
  }
  return { keep: layers.filter((l) => keepIds.has(l.id)), dropped };
}

/** Shared by the page: it only keeps ids apart. */
let counter = 0;
const newId = () => `ul-${Date.now().toString(36)}-${(counter++).toString(36)}`;

export interface UserData {
  store: Store<UserDataState>;
  add(layer: Omit<UserLayer, "id" | "visible"> & { id?: string }): UserLayer;
  remove(id: string): void;
  setVisible(id: string, visible: boolean): void;
  clear(): void;
  /** Add a drawn feature (creating the drawing layer on first use). Returns its id. */
  addDrawn(feature: Omit<UserFeature, "id">): string;
  removeFeature(featureId: string): void;
}

/** `onError` gets what a listener of the store throws (see core/store.ts). */
export function createUserData(
  storage: StorageLike | null,
  maxStoredBytes: number,
  onError?: (e: unknown) => void,
): UserData {
  const store = createStore<UserDataState>({ layers: loadLayers(storage) }, onError);
  const persist = () => {
    try {
      const { keep, dropped } = selectForStorage(store.get().layers, maxStoredBytes);
      if (keep.length === 0) storage?.removeItem(STORAGE_KEY);
      else storage?.setItem(STORAGE_KEY, JSON.stringify({ layers: keep.map(({ notSaved: _n, ...l }) => l) }));
      const flagged = store.get().layers.map((l) => {
        const lost = dropped.includes(l.id);
        return Boolean(l.notSaved) === lost ? l : { ...l, notSaved: lost };
      });
      if (flagged.some((l, i) => l !== store.get().layers[i])) store.update(() => ({ layers: flagged }));
    } catch {
      // Storage full or blocked (private mode): the layers still work for this visit.
    }
  };
  store.subscribe((n, p) => {
    if (n.layers !== p.layers) persist(); // flagging notSaved re-enters once, then settles
  });
  const set = (fn: (l: UserLayer[]) => UserLayer[]) => store.update((s) => ({ layers: fn(s.layers) }));
  return {
    store,
    add(layer) {
      const l: UserLayer = { visible: true, ...layer, id: layer.id ?? newId() };
      set((ls) => [...ls, l]);
      return l;
    },
    remove: (id) => set((ls) => ls.filter((l) => l.id !== id)),
    setVisible: (id, visible) => set((ls) => ls.map((l) => (l.id === id ? { ...l, visible } : l))),
    clear: () => set(() => []),
    addDrawn(feature) {
      const id = `f-${Date.now().toString(36)}-${(counter++).toString(36)}`;
      const f: UserFeature = { ...feature, id };
      set((ls) => {
        const has = ls.some((l) => l.id === DRAWN_ID);
        if (!has)
          return [
            ...ls,
            {
              id: DRAWN_ID,
              title: DRAWN_TITLE,
              kind: "geojson",
              visible: true,
              drawn: true,
              data: { type: "FeatureCollection", features: [f] },
            },
          ];
        return ls.map((l) =>
          l.id === DRAWN_ID && l.data
            ? { ...l, visible: true, data: { ...l.data, features: [...l.data.features, f] } }
            : l,
        );
      });
      return id;
    },
    removeFeature(featureId) {
      set((ls) =>
        ls.flatMap((l) => {
          if (!l.data || !l.data.features.some((f) => f.id === featureId)) return [l];
          const features = l.data.features.filter((f) => f.id !== featureId);
          // An empty drawing layer disappears; an imported layer keeps its (now smaller) data.
          return features.length === 0 && l.drawn ? [] : [{ ...l, data: { ...l.data, features } }];
        }),
      );
    },
  };
}
