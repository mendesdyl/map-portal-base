// Keeps OpenLayers layers in step with state.layers: creates, updates, reorders and disposes
// handles, and applies opacity/visibility/z-index uniformly. A layer with fallbacks is driven by a
// ChainRun (fallback.ts), which may replace its handle with one for another service.
import type LayerGroup from "ol/layer/Group";
import { runAll } from "../core/cleanup";
import { chainLength, layerVia, serviceOf } from "../core/sourceChain";
import type { Store } from "../core/store";
import { timeTemplate } from "../core/steps";
import type { AppState, Config, LayerConfig, LayerInstance, LayerSource, When } from "../core/types";
import { layerWindow } from "../time/layerWindow";
import { sameWhen, whenText } from "../time/window";
import { ChainRun, createFallbackMemory, type ChainHooks, type Report } from "./fallback";
import { setDataAt } from "./layerData";
import type { LayerContext, LayerHandle } from "./registry";

interface Entry {
  handle: LayerHandle | null;
  inst: LayerInstance;
  /** Position in draw order. */
  order: number;
  /** The window it is asked for: its own when it is pinned, else the portal's. */
  asked: When;
  /** The clock when that was asked. "The latest day" stays what it was then until something else is asked. */
  at: Date;
  source: LayerSource;
  /** What the source that draws it now shows of what is asked. Everyone who speaks about the layer means this window. */
  shown: When;
  run?: ChainRun;
}

/** z-index base for data layers; basemap sits below, labels and drawings above. */
export const Z_DATA = 100;

const fit = (source: LayerSource, { asked, at }: Pick<Entry, "asked" | "at">): When =>
  layerWindow(timeTemplate(source), asked, at);

/** Where a layer with other services keeps a message with a button, apart from what the next service says. */
const actionOf = (uid: string) => `${uid}-action`;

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

  /** Layers whose code broke when they were made or changed. That is taken back when they manage it after all. */
  const broken = new Set<string>();
  const broke = (cfg: LayerConfig, uid: string, e: unknown) => {
    broken.add(uid);
    ctx.status({ level: "error", text: `${cfg.title}: ${(e as Error).message}`, uid });
  };
  const managed = (uid: string) => {
    if (broken.delete(uid)) ctx.clearStatus?.(uid);
  };
  /** What a layer says itself takes the place of that. */
  const own: LayerContext = {
    ...ctx,
    status: (msg) => {
      if (msg.uid) broken.delete(msg.uid);
      ctx.status(msg);
    },
    clearStatus: (uid) => {
      broken.delete(uid);
      ctx.clearStatus?.(uid);
    },
  };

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

  /** Tells everyone what the map shows of the layer. After its status, so no one takes an old "ok" for the new window. */
  const drew = ({ inst, shown: when, at }: Entry) => ctx.active?.drew(inst.uid, { when, at });

  const build = (entry: Entry, cfg: LayerConfig, context: LayerContext) => {
    const factory = ctx.factory(cfg.source.type);
    if (!factory) throw new Error(`no renderer for "${cfg.source.type}" yet`);
    entry.source = cfg.source;
    entry.shown = fit(cfg.source, entry);
    drew(entry);
    const handle = factory(cfg, entry.inst, entry.shown, context);
    entry.handle = handle;
    setDataAt(handle.layer, handle.dataAt && ((place) => handle.dataAt?.(place)));
    group.getLayers().push(handle.layer);
  };

  /** The context one handle of a chain sees: its reports go to the run, which decides what gets through. */
  const watched = (report: Report): LayerContext => ({
    ...own,
    health: (_uid, result, why) => report.health(result, why),
    status: (msg) => {
      if (!report.status(msg)) return;
      // Kept apart from the layer's own messages, which the next service's loading would replace.
      own.status(msg.action && msg.uid ? { ...msg, uid: actionOf(msg.uid) } : msg);
    },
    clearStatus: (uid) => {
      if (!report.alive()) return;
      if (!report.muted()) own.clearStatus?.(uid);
      report.idle();
    },
  });

  /** The context of a layer with one service: nothing to move on to, but others want to know that it draws. */
  const alone = (uid: string): LayerContext => ({
    ...own,
    health: (_uid, result) => {
      if (result === "ok") ctx.active?.set(uid, { index: 0, status: "ok" });
    },
  });

  const serviceName = (cfg: LayerConfig) => serviceOf(config, cfg)?.shortName;

  const chain = (entry: Entry, cfg: LayerConfig): ChainRun => {
    const uid = entry.inst.uid;
    const title = cfg.shortTitle ?? cfg.title;
    const hooks: ChainHooks = {
      draw(index, report) {
        remove(entry);
        ctx.clearStatus?.(uid);
        build(entry, layerVia(cfg, index), watched(report));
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
      exhausted(noData, error, failure) {
        if (!entry.handle && error) {
          ctx.status({ level: "error", text: `${cfg.title}: ${error.message}`, uid });
          return;
        }
        if (!noData && failure !== null) {
          const why = failure ? ` (${failure})` : "";
          ctx.status({ level: "error", text: `${title}: could not load${why}`, uid });
          return;
        }
        const when = fit(cfg.source, entry);
        ctx.status(
          noData ?? {
            level: "error",
            text: `${title}: No data for ${whenText(when)}`,
            uid,
            noData: { layerId: cfg.id, when },
          },
        );
      },
      cleared: () => ctx.clearStatus?.(uid),
    };
    return new ChainRun({
      cfg,
      memory,
      policy: ctx.app.fallback,
      when: entry.asked,
      at: entry.at,
      visible: entry.inst.visible,
      lacks: ctx.lacks,
      hooks,
    });
  };

  /** Takes over the window that is asked for. True when that changes what the layer's own or current source shows. */
  const ask = (entry: Entry, cfg: LayerConfig, asked: When): boolean => {
    if (sameWhen(asked, entry.asked)) return false;
    const { shown } = entry;
    const own = fit(cfg.source, entry);
    entry.asked = asked;
    entry.at = new Date();
    entry.shown = fit(entry.source, entry);
    return !sameWhen(shown, entry.shown) || !sameWhen(own, fit(cfg.source, entry));
  };

  const apply = (state: AppState) => {
    const seen = new Set<string>();
    state.layers.forEach((inst, i) => {
      seen.add(inst.uid);
      const cfg = config.layers.get(inst.id);
      if (!cfg) return;
      const asked = inst.when ?? state.when;
      let entry = entries.get(inst.uid);
      if (!entry) {
        const { source } = cfg;
        const at = new Date();
        entry = { handle: null, inst, order: i, asked, at, source, shown: fit(source, { asked, at }) };
        if (chainLength(cfg) > 1) {
          entries.set(inst.uid, entry);
          entry.run = chain(entry, cfg);
          entry.run.start();
        } else {
          try {
            build(entry, cfg, alone(inst.uid));
            managed(inst.uid);
          } catch (e) {
            broke(cfg, inst.uid, e);
            return;
          }
          entries.set(inst.uid, entry);
        }
      } else if (entry.inst !== inst || !sameWhen(entry.asked, asked)) {
        const old = entry.inst;
        entry.inst = inst;
        const moved = ask(entry, cfg, asked);
        const { run } = entry;
        let replaced = false;
        if (run) {
          // Visibility first, so a layer shown and restyled at once times its new requests.
          run.setVisible(inst.visible);
          run.follow(asked, entry.at);
          if (moved) replaced = run.changeWhen(asked, entry.at);
          else if (STYLE_KEYS.some((k) => old[k] !== inst[k])) run.restyle();
        } else if (moved) ctx.active?.set(inst.uid, { index: 0, status: "trying" });
        drew(entry);
        try {
          if (!replaced) entry.handle?.update(inst, entry.shown);
          managed(inst.uid);
        } catch (e) {
          broke(cfg, inst.uid, e);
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
      if (entry.run) for (const key of [uid, actionOf(uid)]) ctx.clearStatus?.(key);
      ctx.active?.remove(uid);
    }
    for (const uid of broken) if (!seen.has(uid)) managed(uid);
  };

  apply(store.get());
  const unsubscribe = store.subscribe((next, prev) => {
    // The newest state: another listener may have changed it since, and what is old already need not be drawn.
    if (next.layers !== prev.layers || !sameWhen(next.when, prev.when)) apply(store.get());
  });
  return () => {
    unsubscribe();
    const gone = [...entries.values()];
    entries.clear();
    runAll(gone.flatMap((entry) => [() => entry.run?.dispose(), () => remove(entry)]));
  };
}
