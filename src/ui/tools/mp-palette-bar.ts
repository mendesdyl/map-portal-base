// Horizontal colour bar with min / max / tick labels, shown under an active layer in the Layers panel.
// Drawn from config (palettes.json stops, the layer's style, the instance's style edits): no image,
// so the text is ours, readable in both themes, and follows the style editor live. Layers without a
// `style` (imagery, KML, features) render nothing.
import { html, css, nothing } from "lit";
import { MpElement } from "../base";
import type { AppState, LayerConfig, LayerInstance } from "../../core/types";
import { activeCrop, effectiveStyle } from "../../core/layerStyle";
import { buildPaletteBar, type PaletteBarModel } from "./paletteBar";
import { openPaletteEditor } from "./paletteEditor";
import { paletteFor } from "../../core/palettes";
import { isRepainted } from "../registry";
import { canStyle } from "./styleLogic";
import { unitLabel, unitStyles } from "../tooltip";

export class MpPaletteBar extends MpElement {
  static override properties = {
    ...MpElement.properties,
    layerId: { attribute: false },
    uid: { attribute: false },
  };
  declare layerId: string;
  /** Show this exact instance (a study copy); absent, the one of `layerId` that is not pinned. */
  declare uid: string | undefined;

  protected override watches(n: AppState, p: AppState): boolean {
    return n.layers !== p.layers;
  }

  protected override watchesSources(): boolean {
    return true;
  }

  /** By `uid` when given; else the layer that follows the portal's window (pinned study copies are separate). */
  private instance(): LayerInstance | undefined {
    const { layers } = this.state;
    return this.uid
      ? layers.find((l) => l.uid === this.uid)
      : layers.find((l) => l.id === this.layerId && !l.when);
  }

  private open(e: Event): void {
    const inst = this.instance();
    const cfg = inst && this.ctx.config.layers.get(inst.id);
    if (inst && cfg) openPaletteEditor(this.ctx, inst, cfg, e.currentTarget as HTMLElement);
  }

  private model(): PaletteBarModel | null {
    const { config } = this.ctx;
    if (config.app.ui?.layerListPalette === false) return null;
    const inst = this.instance();
    const cfg: LayerConfig | undefined = inst && config.layers.get(inst.id);
    if (!cfg?.style || !inst) return null;
    const drawn = this.ctx.active.cfgFor(cfg, inst);
    const repainted = isRepainted(this.ctx.registry, drawn);
    if (!canStyle(cfg, drawn, repainted)) return null;
    const st = effectiveStyle(cfg, inst);
    return buildPaletteBar({
      palette: paletteFor(config.palettes, st.palette),
      range: st.range,
      crop: activeCrop(drawn, inst, repainted),
      scale: st.scale,
      units: cfg.style.units,
      glossary: config.units,
      ...(cfg.style.bands ? { bands: cfg.style.bands } : {}),
    });
  }

  override render() {
    const m = this.model();
    this.hidden = m === null;
    if (!m) return nothing;
    const inst = this.instance();
    const title = (inst && this.ctx.config.layers.get(inst.id)?.title) ?? "";
    // Only the colour bar is the button (it has no visible text, so its name need not repeat the
    // labels); the img inside keeps the text description, which the button exposes as its description.
    return html`<div class="wrap">
      <button
        type="button"
        class="barbtn"
        aria-label=${`Edit palette: ${title}`}
        aria-describedby="desc"
        title="Edit palette"
        @click=${this.open}
      >
        <span
          class="bar"
          id="desc"
          role="img"
          aria-label=${m.ariaLabel}
          style=${`background-image:${m.gradient}`}
        ></span>
      </button>
      <div class="labels" aria-hidden="true">
        <span class="end min">${m.minLabel}</span>
        ${m.ticks.map((t) => html`<span class="tick" style=${`inset-inline-start:${(t.pos * 100).toFixed(2)}%`}>${t.label}</span>`)}
        <span class="end max">${m.maxLabel}</span>
      </div>
      ${m.units ? html`<div class="units" aria-hidden="true">${unitLabel(m.units, m.unitsName)}</div>` : nothing}
    </div>`;
  }

  static override styles = [
    ...MpElement.styles,
    unitStyles,
    css`
      :host {
        display: block;
        min-inline-size: 0;
      }
      :host([hidden]) {
        display: none;
      }
      .wrap {
        padding: 2px 8px 6px var(--mp-palette-bar-inset, 24px);
      }
      .barbtn {
        display: block;
        inline-size: 100%;
        border-radius: 4px;
        cursor: pointer;
      }
      .barbtn:hover .bar {
        border-color: var(--mp-fg-muted);
      }
      .bar {
        display: block;
        block-size: 14px;
        border: 1px solid var(--mp-border);
        border-radius: 3px;
        box-sizing: border-box;
        forced-color-adjust: none;
      }
      .labels {
        position: relative;
        block-size: 16px;
        margin-block-start: 2px;
        font-size: 11px;
        line-height: 16px;
        color: var(--mp-fg-muted);
        font-variant-numeric: tabular-nums;
      }
      .labels span {
        position: absolute;
        inset-block-start: 0;
        white-space: nowrap;
      }
      .labels .min {
        inset-inline-start: 0;
      }
      .labels .max {
        inset-inline-end: 0;
      }
      .labels .tick {
        transform: translateX(-50%);
      }
      .labels .tick::before {
        content: "";
        position: absolute;
        inset-block-start: -4px;
        inset-inline-start: 50%;
        block-size: 3px;
        border-inline-start: 1px solid var(--mp-fg-muted);
      }
      .units {
        font-size: 11px;
        line-height: 14px;
        color: var(--mp-fg-muted);
        text-align: end;
      }
    `,
  ];
}

customElements.define("mp-palette-bar", MpPaletteBar);
