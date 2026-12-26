// What one portal is made of. Features bring source types, legends, panels, tools and the rest through
// PortalApi, which is the only way in: the built-in ones (src/features/) use it too. Every startPortal call
// makes its own registry, so two portals on a page never see each other's parts.
import { createNamed } from "../core/named";
import type { LayerConfig, LayerInstance, SourceTraits } from "../core/types";
import type { IdentifyProvider } from "../map/identify";
import type { LayerFactory } from "../map/registry";
import type { AvailabilityProvider } from "../services/availability";
import type { LiveReader } from "../services/featureLive";
import { checkedLegend, NO_LEGEND, type LegendBuilder } from "../services/legend";
import { createReporter, type Reporter } from "../services/report";
import { LAYER_FIELDS, type UrlField } from "../url/layerFields";
import type { AppContext } from "./context";
import type { IconShape } from "./icons";
import type { PanelDef } from "./panels";
import type { TimeControlDef } from "./timeControl";

interface ToolBase {
  id: string;
  /** The button's name and tooltip. */
  label: string;
  icon: IconShape;
  /** Lowest first; default 100. */
  order?: number;
}

/** A button for the whole map, in the toolbar over it. */
export interface MapTool extends ToolBase {
  scope?: "map";
  /** Keyboard shortcut: a single key, no modifiers. */
  key?: string;
  run(ctx: AppContext, trigger: HTMLElement | null): void;
}

/** A button on every layer it applies to, in the layer list and under "On the map". */
export interface LayerTool extends ToolBase {
  scope: "layer";
  /** `drawn` is the layer as it is drawn now: a replacement service has its own source. */
  applies(cfg: LayerConfig, drawn: LayerConfig, ctx: AppContext): boolean;
  run(ctx: AppContext, inst: LayerInstance, cfg: LayerConfig, trigger: HTMLElement): void;
}

export type ToolDef = MapTool | LayerTool;

/**
 * What a feature can add. Call it inside `setup` only. A type or id that is taken is an error. A part that
 * throws later takes nothing with it but itself: the console names it, and where the user sees it, it says so.
 */
export interface PortalApi {
  /** How layers with this `source.type` are drawn. */
  source(type: string, factory: LayerFactory, traits?: SourceTraits): void;
  /** What the legend shows for a source type: another image, a caption, colour classes. */
  legend(type: string, build: LegendBuilder): void;
  /** Answers "what is here?" when the user clicks the map. */
  identify(provider: IdentifyProvider): void;
  /** Says when a layer of a source type cannot be shown, and why. */
  availability(provider: AvailabilityProvider): void;
  /** Reads a service's latest reading for the popup; a layer's `popup.live.parser` names it. */
  liveReader(name: string, read: LiveReader): void;
  /** A button: over the map, or on each layer (`scope: "layer"`). */
  tool(tool: ToolDef): void;
  /** A drawer panel with its button. */
  panel(panel: PanelDef): void;
  /** What stands in the place of the date bar, for example a timeline. One in a portal. */
  timeControl(control: TimeControlDef): void;
  /** One more value per layer in the address, kept in `LayerInstance.extra`. */
  urlField(field: UrlField): void;
}

export interface Feature {
  /** Names the feature in messages. */
  id: string;
  setup(api: PortalApi): void;
}

export interface Registry {
  factory(type: string): LayerFactory | undefined;
  /** An unknown type has none. */
  traits(type: string): SourceTraits;
  legend(type: string): LegendBuilder | undefined;
  identify(): IdentifyProvider[];
  availability(type: string): AvailabilityProvider | undefined;
  liveReader(name: string): LiveReader | undefined;
  mapTools(): MapTool[];
  layerTools(): LayerTool[];
  panels(): PanelDef[];
  /** Without one there is the date bar. */
  timeControl(): TimeControlDef | undefined;
  urlFields(): UrlField[];
}

/** True when we paint the layer's pixels ourselves, so its palette, range and crop controls work. */
export const isRepainted = (registry: Pick<Registry, "traits">, cfg: LayerConfig): boolean =>
  registry.traits(cfg.source.type).repainted === true;

const DATE_BAR = "the date bar";
const NO_TRAITS: SourceTraits = Object.freeze({});
const byOrder = <T extends ToolBase>(tools: T[]): T[] =>
  tools.sort((a, b) => (a.order ?? 100) - (b.order ?? 100));

/** Makes `fn` safe to call. When it throws, the console says so once, and `instead` is what it gives. */
const guardWith =
  (report: Reporter) =>
  <A extends unknown[], R>(what: string, fn: (...args: A) => R, instead: R): ((...args: A) => R) => {
    let told = false;
    return (...args) => {
      try {
        return fn(...args);
      } catch (e) {
        if (!told) report(what, e);
        told = true;
        return instead;
      }
    };
  };
type Guard = ReturnType<typeof guardWith>;

/** `run` of a button. When it fails, at once or later, the user reads that it did. */
function guardedRun<A extends unknown[]>(
  what: string,
  label: string,
  run: (ctx: AppContext, ...args: A) => unknown,
): (ctx: AppContext, ...args: A) => void {
  return (ctx, ...args) => {
    const failed = (e: unknown) => {
      ctx.report(what, e);
      const why = e instanceof Error ? e.message : String(e);
      ctx.status.push({ level: "error", text: `${label}: this did not work (${why})` });
    };
    try {
      void Promise.resolve(run(ctx, ...args)).catch(failed);
    } catch (e) {
      failed(e);
    }
  };
}

/** The feature's own object with some methods replaced, whether it is a literal, frozen or of a class. */
const withMethods = <T extends object>(part: T, methods: Partial<T>): T =>
  Object.create(part, Object.getOwnPropertyDescriptors(methods)) as T;

function guardedTool(guarded: Guard, tool: ToolDef, by: string): ToolDef {
  const what = `tool "${tool.id}" of ${by}`;
  if (tool.scope !== "layer") {
    const run = guardedRun(what, tool.label, (ctx, trigger: HTMLElement | null) => tool.run(ctx, trigger));
    return withMethods(tool, { run });
  }
  return withMethods(tool, {
    applies: guarded(what, (cfg, drawn, ctx) => tool.applies(cfg, drawn, ctx), false),
    run: guardedRun(what, tool.label, (ctx, inst: LayerInstance, cfg: LayerConfig, trigger: HTMLElement) =>
      tool.run(ctx, inst, cfg, trigger),
    ),
  });
}

function guardedField(guarded: Guard, field: UrlField, by: string): UrlField {
  const what = `URL field "${field.key}" of ${by}`;
  return withMethods(field, {
    encode: guarded(what, (inst, cfg, when) => field.encode(inst, cfg, when), undefined),
    decode: guarded(what, (value, cfg, when) => field.decode(value, cfg, when), null),
  });
}

/** Runs every feature's `setup`, in order. Throws when a name is taken: that is a mistake in the portal. */
export function createRegistry(features: readonly Feature[], report = createReporter()): Registry {
  const guarded = guardWith(report);
  const ids = createNamed<Feature>("feature");
  const sources = createNamed<{ factory: LayerFactory; traits: SourceTraits }>("source type");
  const legends = createNamed<LegendBuilder>("legend for source type");
  const providers = createNamed<IdentifyProvider>("identify provider");
  const availability = createNamed<AvailabilityProvider>("availability check for source type");
  const readers = createNamed<LiveReader>("live reader");
  const tools = createNamed<ToolDef>("tool");
  const panels = createNamed<PanelDef>("panel");
  const timeControls = createNamed<TimeControlDef>("control in the place of");
  const shortcuts = createNamed<string>("shortcut");
  const fields = createNamed<UrlField>("URL field");
  for (const f of LAYER_FIELDS) fields.add(f.key, f, "the base");

  for (const feature of features) {
    const by = `feature "${feature.id}"`;
    ids.add(feature.id, feature, by);
    let settingUp = true;
    const adding =
      <A extends unknown[]>(add: (...args: A) => void) =>
      (...args: A) => {
        // The panels, the map and the address are read once, so something added later would half work.
        if (!settingUp) throw new Error(`${by}: register everything inside setup()`);
        add(...args);
      };
    const shortcut = (key: string | undefined, what: string) => {
      if (key !== undefined) shortcuts.add(key, what, `${what} of ${by}`);
    };
    feature.setup({
      source: adding((type, factory, traits = NO_TRAITS) => sources.add(type, { factory, traits }, by)),
      legend: adding((type, build) =>
        legends.add(
          type,
          guarded(
            `legend for source type "${type}" of ${by}`,
            (request) => checkedLegend(build(request)),
            NO_LEGEND,
          ),
          by,
        ),
      ),
      identify: adding((provider) => providers.add(provider.id, provider, by)),
      availability: adding((provider) => availability.add(provider.type, provider, by)),
      liveReader: adding((name, read) => readers.add(name, read, by)),
      tool: adding((tool) => {
        tools.add(tool.id, guardedTool(guarded, tool, by), by);
        if (tool.scope !== "layer") shortcut(tool.key, `tool "${tool.id}"`);
      }),
      panel: adding((panel) => {
        panels.add(panel.id, panel, by);
        shortcut(panel.key, `panel "${panel.id}"`);
      }),
      timeControl: adding((control) => timeControls.add(DATE_BAR, control, by)),
      urlField: adding((field) => {
        // The codec drops any other key when it writes the address.
        if (!/^[a-z][a-z0-9]*$/i.test(field.key))
          throw new Error(`${by}: the URL field "${field.key}" must be letters and digits`);
        fields.add(field.key, guardedField(guarded, field, by), by);
      }),
    });
    settingUp = false;
  }

  return {
    factory: (type) => sources.get(type)?.factory,
    traits: (type) => sources.get(type)?.traits ?? NO_TRAITS,
    legend: (type) => legends.get(type),
    identify: () => providers.values(),
    availability: (type) => availability.get(type),
    liveReader: (name) => readers.get(name),
    mapTools: () => byOrder(tools.values().filter((t): t is MapTool => t.scope !== "layer")),
    layerTools: () => byOrder(tools.values().filter((t): t is LayerTool => t.scope === "layer")),
    panels: () => panels.values().sort((a, b) => a.order - b.order),
    timeControl: () => timeControls.get(DATE_BAR),
    urlFields: () => fields.values(),
  };
}
