// Which service draws each layer instance right now. The map writes it when it moves to a layer's next
// service; the UI (layer description, legend, colour bar, point values) reads it. Not part of the URL
// state: a shared link starts again from the layer's own source.
import { layerVia } from "../core/sourceChain";
import type { LayerConfig, LayerInstance } from "../core/types";

export type SourceStatus = "trying" | "ok" | "failed";

export interface ActiveSource {
  /** Position in the layer's chain; 0 = its own source. See core/sourceChain.ts. */
  index: number;
  /** failed: every service in the chain was tried and none had data. */
  status: SourceStatus;
}

export interface ActiveSources {
  get(uid: string): ActiveSource;
  /** The layer config as the current service draws it (layerVia). */
  cfgFor(cfg: LayerConfig, inst: Pick<LayerInstance, "uid">): LayerConfig;
  set(uid: string, next: ActiveSource): void;
  remove(uid: string): void;
  /** Called with the layer uid after each change; returns the unsubscribe function. */
  subscribe(fn: (uid: string) => void): () => void;
}

const INITIAL: Readonly<ActiveSource> = { index: 0, status: "trying" };

export function createActiveSources(): ActiveSources {
  const entries = new Map<string, ActiveSource>();
  const listeners = new Set<(uid: string) => void>();
  const emit = (uid: string) => [...listeners].forEach((fn) => fn(uid));
  const get = (uid: string) => entries.get(uid) ?? INITIAL;
  return {
    get,
    cfgFor: (cfg, inst) => layerVia(cfg, get(inst.uid).index),
    set(uid, next) {
      const old = get(uid);
      if (entries.has(uid) && old.index === next.index && old.status === next.status) return;
      entries.set(uid, next);
      emit(uid);
    },
    remove(uid) {
      if (entries.delete(uid)) emit(uid);
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}
