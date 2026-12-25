// The per-layer tool row shared by the layer tree rows and the "On the map" section of the Layers
// panel: every button registered in layerTools.ts, plus "Edit palette" for layers with a style.
import { css, html, nothing, type TemplateResult } from "lit";
import type { LayerConfig, LayerInstance } from "../core/types";
import type { AppContext } from "./context";
import { icon } from "./icons";
import { layerButtons } from "./layerTools";
import { serviceOf } from "../core/sourceChain";
import { openPaletteEditor } from "./tools/paletteEditor";
import { canStyle } from "./tools/styleLogic";

export interface LayerToolsOptions {
  /** Tool ids to leave out, e.g. "info" where the row already has its own (i) button. */
  omit?: readonly string[];
}

export function renderLayerTools(
  ctx: AppContext,
  inst: LayerInstance,
  cfg: LayerConfig,
  opts: LayerToolsOptions = {},
): TemplateResult | typeof nothing {
  const buttons = layerButtons(cfg).filter((b) => !opts.omit?.includes(b.id));
  const edit = canStyle(cfg, ctx.active.cfgFor(cfg, inst));
  if (!buttons.length && !edit) return nothing;
  return html`<div class="layer-tools">
    ${
      edit
        ? html`<button
            type="button"
            class="icon-btn"
            data-tool="palette"
            aria-label=${`Edit palette: ${cfg.title}`}
            title="Edit palette"
            @click=${(e: Event) => openPaletteEditor(ctx, inst, cfg, e.currentTarget as HTMLElement)}
          >
            ${icon("tune")}
          </button>`
        : nothing
    }
    ${buttons.map(
      (b) =>
        html`<button
          type="button"
          class="icon-btn"
          data-tool=${b.id}
          aria-label=${`${b.label}: ${cfg.title}`}
          title=${b.label}
          @click=${(e: Event) => b.run(ctx, inst, cfg, e.currentTarget as HTMLElement)}
        >
          ${icon(b.icon)}
        </button>`,
    )}
  </div>`;
}

/** "via NASA GIBS" on a layer that a stand-in service is drawing; nothing otherwise. */
export function renderViaBadge(
  ctx: AppContext,
  inst: LayerInstance,
  cfg: LayerConfig,
): TemplateResult | typeof nothing {
  const drawn = ctx.active.cfgFor(cfg, inst);
  if (drawn === cfg) return nothing;
  const name = serviceOf(ctx.config, drawn)?.shortName ?? "another service";
  const usual = serviceOf(ctx.config, cfg)?.shortName ?? "the usual server";
  const why = `: ${usual} could not draw this date`;
  return html`<span class="via" title=${`Drawn by ${name}${why}`}
    >via ${name}<span class="visually-hidden">${why}</span></span
  >`;
}

/** Styles for `.layer-tools`; add to the stylesheet list of any component that renders the row. */
export const layerToolsStyles = css`
  .layer-tools {
    display: flex;
    flex-wrap: wrap;
    gap: 2px;
    padding: 2px 4px 0;
  }
  .via {
    display: inline-block;
    justify-self: start;
    padding: 0 6px;
    border: 1px solid var(--mp-border);
    border-radius: 999px;
    font-size: 11px;
    line-height: 16px;
    color: var(--mp-fg-muted);
  }
`;
