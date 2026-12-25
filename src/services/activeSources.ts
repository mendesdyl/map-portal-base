// Which service draws each layer instance right now, and for which window. The map writes it when it draws; the UI
// (layer description, legend, colour bar, point values, study copies, downloads) reads it, and never works out
// itself what the map shows. Not part of the URL state: a shared link starts again from the layer's own source.
import { layerVia } from "../core/sourceChain";
import { timeTemplate } from "../core/steps";
import type { AppState, LayerConfig, LayerInstance, When } from "../core/types";
import { layerWindow } from "../time/layerWindow";
import { sameWhen } from "../time/window";

export type SourceStatus = "trying" | "ok" | "failed";

export interface ActiveSource {
  /** Position in the layer's chain; 0 = its own source. See core/sourceChain.ts. */
  index: number;
  /** failed: every service in the chain was tried and none had data. */
  status: SourceStatus;
}

/** What the map drew a layer for. */
export interface Drawn {
  when: When;
  /** The clock it was worked out with. What else is asked about the layer is worked out with it too. */
  at: Date;
}

export interface ActiveSources {
  get(uid: string): ActiveSource;
  /** The layer config as the current service draws it (layerVia). */
  cfgFor(cfg: LayerConfig, inst: Pick<LayerInstance, "uid">): LayerConfig;
  set(uid: string, next: ActiveSource): void;
  /** The map drew the layer. */
  drew(uid: string, drawn: Drawn): void;
  /**
   * The window that the layer shows: the one the map drew, however far the clock has moved since. Only for a layer
   * that the map has not drawn is it worked out here, from what is asked of it now.
   */
  shown(cfg: LayerConfig, inst: Pick<LayerInstance, "uid" | "when">, state: Pick<AppState, "when">): When;
  /**
   * The clock for whatever is asked about a layer beside what it shows, such as the dates of its other services: that of
   * the drawing, and the present for a layer that is not on the map.
   */
  clock(uid?: string): Date;
  remove(uid: string): void;
  /** Called with the layer uid after each change; returns the unsubscribe function. */
  subscribe(fn: (uid: string) => void): () => void;
}

const INITIAL: Readonly<ActiveSource> = { index: 0, status: "trying" };

export function createActiveSources(): ActiveSources {
  const entries = new Map<string, ActiveSource>();
  const drawings = new Map<string, Drawn>();
  const listeners = new Set<(uid: string) => void>();
  const emit = (uid: string) => [...listeners].forEach((fn) => fn(uid));
  const get = (uid: string) => entries.get(uid) ?? INITIAL;
  const cfgFor = (cfg: LayerConfig, inst: Pick<LayerInstance, "uid">) => layerVia(cfg, get(inst.uid).index);
  return {
    get,
    cfgFor,
    set(uid, next) {
      const old = get(uid);
      if (entries.has(uid) && old.index === next.index && old.status === next.status) return;
      entries.set(uid, next);
      emit(uid);
    },
    drew(uid, drawn) {
      const old = drawings.get(uid);
      drawings.set(uid, drawn);
      if (!sameWhen(old?.when, drawn.when)) emit(uid);
    },
    shown: (cfg, inst, state) =>
      drawings.get(inst.uid)?.when ??
      layerWindow(timeTemplate(cfgFor(cfg, inst).source), inst.when ?? state.when, new Date()),
    clock: (uid = "") => drawings.get(uid)?.at ?? new Date(),
    remove(uid) {
      const drawn = drawings.delete(uid);
      if (entries.delete(uid) || drawn) emit(uid);
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}
