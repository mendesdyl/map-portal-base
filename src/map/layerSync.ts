// Keeps OpenLayers layers in step with state.layers: creates, updates, reorders and disposes
// handles, and applies opacity/visibility/z-index uniformly. A layer with fallbacks is driven by a
// ChainRun (fallback.ts), which may replace its handle with one for another service.
import type LayerGroup from "ol/layer/Group";
import { runAll } from "../core/cleanup";
import { chainLength, layerVia, serviceOf } from "../core/sourceChain";
import type { Store } from "../core/store";
import type { AppState, Config, LayerConfig, LayerInstance } from "../core/types";
import { ChainRun, createFallbackMemory, type ChainHooks, type Report } from "./fallback";
import { setDataAt } from "./layerData";
import type { LayerContext, LayerHandle } from "./registry";

interface Entry {
  handle: LayerHandle | null;
  inst: LayerInstance;
  /** Position in draw order. */
  order: number;
  run?: ChainRun;
}

/** z-index base for data layers; basemap sits below, labels and drawings above. */
export const Z_DATA = 100;

const STYLE_KEYS = ["palette", "range", "scale", "outside", "crop"] as const;

/** Returns what stops it: every layer is removed and disposed of. */
export function syncLayers(
  group: LayerGroup,
  store: Store<AppState>,
  config: Config,
  ctx: LayerContext,
): () => void {
  const entries = new Map<string, Entry>();
  const memory = createFallbackMemory();

  /** Opacity, visibility, z-order and uid for whatever handle the entry has now. */
  const present = (entry: Entry) => {
    const { handle, inst, order } = entry;
    if (!handle) return;
    const l = handle.layer;
    l.setOpacity(inst.opacity);
    l.setVisible(inst.visible);
    l.setZIndex(Z_DATA + order);
    l.set("uid", inst.uid);
  };

  const remove = (entry: Entry) => {
    const { handle } = entry;
    if (!handle) return;
    group.getLayers().remove(handle.layer);
    entry.handle = null;
    handle.dispose?.();
  };

  const build = (entry: Entry, cfg: LayerConfig, state: AppState, context: LayerContext) => {
    const factory = ctx.factory(cfg.source.type);
    if (!factory) throw new Error(`no renderer for "${cfg.source.type}" yet`);
    const handle = factory(cfg, entry.inst, state, context);
    entry.handle = handle;
    setDataAt(handle.layer, handle.dataAt && ((place) => handle.dataAt?.(place)));
    group.getLayers().push(handle.layer);
  };

  /** The context one handle of a chain sees: its reports go to the run, which decides what gets through. */
  const watched = (report: Report): LayerContext => ({
    ...ctx,
    health: (_uid, result) => report.health(result),
    status: (msg) => {
      if (!report.status(msg)) return;
      // Kept apart from the layer's own messages, which the next service's loading would replace.
      ctx.status(msg.action && msg.uid ? { ...msg, uid: `${msg.uid}-action` } : msg);
    },
    clearStatus: (uid) => {
      if (!report.alive()) return;
      if (!report.muted()) ctx.clearStatus?.(uid);
      report.idle();
    },
  });

  /** The context of a layer with one service: nothing to move on to, but others want to know that it draws. */
  const alone = (uid: string): LayerContext => ({
    ...ctx,
    health: (_uid, result) => {
      if (result === "ok") ctx.active?.set(uid, { index: 0, status: "ok" });
    },
  });

  const serviceName = (cfg: LayerConfig) => serviceOf(config, cfg)?.shortName;

  const chain = (entry: Entry, cfg: LayerConfig, state: AppState): ChainRun => {
    const uid = entry.inst.uid;
    const title = cfg.shortTitle ?? cfg.title;
    const hooks: ChainHooks = {
      draw(index, report) {
        remove(entry);
        ctx.clearStatus?.(uid);
        build(entry, layerVia(cfg, index), store.get(), watched(report));
        present(entry);
      },
      state: (index, status) => ctx.active?.set(uid, { index, status }),
      switched(index) {
        const from = serviceName(cfg) ?? "The usual server";
        const to = serviceName(layerVia(cfg, index)) ?? "another service";
        ctx.status({
          level: "info",
          text: `${title}: ${from} could not draw this date; showing ${to}`,
          uid: `${uid}-via`,
        });
      },
      exhausted(noData, error) {
        if (!entry.handle && error) {
          ctx.status({ level: "error", text: `${cfg.title}: ${error.message}`, uid });
          return;
        }
        const date = entry.inst.date ?? store.get().date;
        ctx.status(
          noData ?? {
            level: "error",
            text: `${title}: No data for ${date}`,
            uid,
            noData: { layerId: cfg.id, date },
          },
        );
      },
      cleared: () => ctx.clearStatus?.(uid),
    };
    return new ChainRun({
      cfg,
      memory,
      policy: ctx.app.fallback,
      date: entry.inst.date ?? state.date,
      visible: entry.inst.visible,
      lacks: ctx.lacks,
      hooks,
    });
  };

  const apply = (state: AppState, prev: AppState | null) => {
    const timeChanged = !prev || prev.date !== state.date || prev.time !== state.time;
    const seen = new Set<string>();
    state.layers.forEach((inst, i) => {
      seen.add(inst.uid);
      const cfg = config.layers.get(inst.id);
      if (!cfg) return;
      let entry = entries.get(inst.uid);
      if (!entry) {
        entry = { handle: null, inst, order: i };
        if (chainLength(cfg) > 1) {
          entries.set(inst.uid, entry);
          entry.run = chain(entry, cfg, state);
          entry.run.start();
        } else {
          try {
            build(entry, cfg, state, alone(inst.uid));
          } catch (e) {
            ctx.status({ level: "error", text: `${cfg.title}: ${(e as Error).message}`, uid: inst.uid });
            return;
          }
          entries.set(inst.uid, entry);
        }
      } else if (entry.inst !== inst || (timeChanged && !inst.date)) {
        const old = entry.inst;
        entry.inst = inst;
        const { run } = entry;
        let replaced = false;
        if (run) {
          // Visibility first, so a layer shown and restyled at once times its new requests.
          run.setVisible(inst.visible);
          if (old.date !== inst.date || (timeChanged && !inst.date))
            replaced = run.changeDate(inst.date ?? state.date);
          else if (STYLE_KEYS.some((k) => old[k] !== inst[k])) run.restyle();
        }
        if (!run && (old.date !== inst.date || (timeChanged && !inst.date)))
          ctx.active?.set(inst.uid, { index: 0, status: "trying" });
        try {
          if (!replaced) entry.handle?.update(inst, state);
        } catch (e) {
          ctx.status({ level: "error", text: `${cfg.title}: ${(e as Error).message}`, uid: inst.uid });
        }
      }
      entry.order = i;
      present(entry);
    });
    for (const [uid, entry] of entries) {
      if (seen.has(uid)) continue;
      entry.run?.dispose();
      remove(entry);
      entries.delete(uid);
      if (entry.run) ctx.clearStatus?.(uid);
      ctx.active?.remove(uid);
    }
  };

  apply(store.get(), null);
  const unsubscribe = store.subscribe((next, prev) => {
    if (next.layers !== prev.layers || next.date !== prev.date || next.time !== prev.time) apply(next, prev);
  });
  return () => {
    unsubscribe();
    const gone = [...entries.values()];
    entries.clear();
    runAll(gone.flatMap((entry) => [() => entry.run?.dispose(), () => remove(entry)]));
  };
}
