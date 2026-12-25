// Compact legend chips for active layers (top of the draw order first). Clicking a layer's name opens
// its colour bar; only one entry is open at a time (accordion, see legendAccordion.ts).
import { html, css, nothing, type PropertyValues } from "lit";
import { CwElement } from "./base";
import type { AppState, LayerConfig, LayerInstance, PointClasses } from "../core/types";
import { removeLayers, selectLayer } from "../core/actions";
import { legendCaption, legendUrl } from "../services/legend";
import { classRange } from "../services/pointClasses";
import { userDataTools } from "../map/userData";
import type { UserLayer } from "../services/userDataStore";
import { resolveUi } from "../core/ui";
import { icon } from "./icons";
import { renderUnits, unitStyles } from "./tooltip";
import { activeCrop, effectiveStyle } from "../map/sources/threddsParams";
import { buildPaletteBar, formatUnits, unitFullName } from "./tools/paletteBar";
import { bandsFor, canStyle } from "./tools/styleLogic";
import { legendDiffers, paletteFor } from "../core/palettes";
import { isRepainted, serviceOf } from "../core/sourceChain";
import { initialAccordion, syncAccordion, toggleAccordion, type Accordion } from "./legendAccordion";

const TIP_DELAY_MS = 500;
const TIP_TEXT = "Remove this layer from the viewer";
const TIP_ID = "cw-legend-tip";

interface Tip {
  right: number;
  top: number | null;
  bottom: number | null;
}

export class CwLegend extends CwElement {
  static override properties = {
    ...CwElement.properties,
    collapsed: { state: true },
    closed: { state: true },
    tip: { state: true },
  };
  declare collapsed: boolean;
  declare closed: boolean;
  declare tip: Tip | null;
  private acc: Accordion = initialAccordion;
  private tipTimer = 0;
  private tipByTouch = false;
  private suppressClick = false;
  private initialised = false;

  constructor() {
    super();
    this.closed = false;
    this.tip = null;
    this.collapsed = true;
  }

  protected override watches(n: AppState, p: AppState): boolean {
    return n.layers !== p.layers || n.selected !== p.selected || n.date !== p.date || n.time !== p.time;
  }

  protected override watchesSources(): boolean {
    return true;
  }

  protected override willUpdate(changed: PropertyValues): void {
    super.willUpdate(changed);
    if (!this.initialised && this.ctx) {
      // Once, when config first arrives: later toggles by the user stick.
      this.initialised = true;
      const phone = window.matchMedia?.("(max-width: 640px)").matches ?? false;
      this.collapsed = phone || resolveUi(this.ctx.config.app).legendStartCollapsed;
    }
    this.acc = syncAccordion(
      this.acc,
      this.state.layers.map((l) => l.uid),
    );
  }

  private offUser: (() => void) | null = null;

  override connectedCallback(): void {
    super.connectedCallback();
    // The user's own layers (My data) live outside AppState; list them here too.
    if (this.ctx && !this.offUser)
      this.offUser = userDataTools(this.ctx.map)?.data.store.subscribe(() => this.requestUpdate()) ?? null;
  }

  protected override updated(): void {
    if (this.ctx && !this.offUser && this.isConnected)
      this.offUser = userDataTools(this.ctx.map)?.data.store.subscribe(() => this.requestUpdate()) ?? null;
  }

  private get userLayers(): UserLayer[] {
    return this.ctx ? (userDataTools(this.ctx.map)?.data.store.get().layers ?? []) : [];
  }

  override disconnectedCallback(): void {
    this.offUser?.();
    this.offUser = null;
    this.hideTip();
    super.disconnectedCallback();
  }

  private readonly onWindowKey = (e: KeyboardEvent): void => {
    if (e.key === "Escape" && this.tip) {
      e.stopPropagation();
      this.hideTip();
    }
  };

  private showTipSoon(btn: HTMLElement, touch = false): void {
    this.hideTip();
    this.tipByTouch = touch;
    this.tipTimer = window.setTimeout(() => {
      const r = btn.getBoundingClientRect();
      const above = r.top > 48;
      this.tip = {
        right: Math.max(8, window.innerWidth - r.right),
        top: above ? null : r.bottom + 6,
        bottom: above ? window.innerHeight - r.top + 6 : null,
      };
      window.addEventListener("keydown", this.onWindowKey, true);
      if (touch) {
        this.suppressClick = true; // the release of a long-press must not remove the layer
        this.tipTimer = window.setTimeout(() => this.hideTip(), 3000);
      }
    }, TIP_DELAY_MS);
  }

  private hideTip(): void {
    window.clearTimeout(this.tipTimer);
    window.removeEventListener("keydown", this.onWindowKey, true);
    if (this.tip) this.tip = null;
  }

  private removeButton(uid: string, title: string) {
    return html`<button
      class="icon-btn small remove"
      aria-label=${`Remove ${title} from the viewer`}
      aria-describedby=${TIP_ID}
      @pointerenter=${(e: PointerEvent) => {
        if (e.pointerType === "mouse") this.showTipSoon(e.currentTarget as HTMLElement);
      }}
      @pointerleave=${(e: PointerEvent) => {
        if (e.pointerType === "mouse") this.hideTip();
      }}
      @pointerdown=${(e: PointerEvent) => {
        if (e.pointerType === "touch") this.showTipSoon(e.currentTarget as HTMLElement, true);
        else this.hideTip();
      }}
      @pointerup=${() => {
        if (this.tipByTouch && !this.tip) this.hideTip(); // a short tap: no tooltip
      }}
      @pointercancel=${() => this.hideTip()}
      @contextmenu=${(e: Event) => {
        if (this.tipByTouch) e.preventDefault();
      }}
      @focus=${(e: FocusEvent) => {
        const el = e.currentTarget as HTMLElement;
        if (el.matches(":focus-visible")) this.showTipSoon(el);
      }}
      @blur=${() => this.hideTip()}
      @click=${() => {
        if (this.suppressClick) {
          this.suppressClick = false;
          return;
        }
        this.hideTip();
        this.ctx.store.update((st) => removeLayers(st, [uid]));
      }}
    >
      ${icon("removeCircle")}
    </button>`;
  }

  override render() {
    const s = this.state;
    const layers = [...s.layers].reverse();
    const user = this.userLayers;
    if (!layers.length && !user.length) return nothing;
    if (this.closed)
      return html`<button class="toggle btn" aria-expanded="false" @click=${() => (this.closed = false)}>
        Legend
      </button>`;
    return html`<section class="legend" aria-label="Legend">
      <div class="bar">
        <button
          class="toggle btn"
          aria-expanded=${!this.collapsed}
          @click=${() => (this.collapsed = !this.collapsed)}
        >
          Legend (${layers.length + user.length})
        </button>
        <button
          class="icon-btn small close"
          aria-label="Close legend"
          title="Close legend"
          @click=${() => (this.closed = true)}
        >
          ${icon("close")}
        </button>
      </div>
      ${
        this.collapsed
          ? nothing
          : html`<ul>
              ${layers.map((inst) => {
                const cfg = this.ctx.config.layers.get(inst.id);
                if (!cfg) return nothing;
                const sel = inst.uid === s.selected;
                const open = this.acc.open === inst.uid;
                const drawn = this.ctx.active.cfgFor(cfg, inst);
                // The colour scale is drawn here for a cropped layer (the server's legend image cannot
                // show a crop) and for a repainted stand-in (which has no server legend).
                const crop = open ? activeCrop(drawn, inst, this.ctx.config.app) : null;
                const repainted = open && canStyle(cfg, drawn) && isRepainted(drawn.source);
                // The image would show other units, or other colours, than the layer has on the map.
                const misleading =
                  open &&
                  drawn.source.type === "thredds-wms" &&
                  (!!drawn.source.units ||
                    legendDiffers(
                      this.ctx.config.palettes,
                      effectiveStyle(cfg, inst).palette,
                      drawn.source,
                      drawn.legend?.url,
                    ));
                const picture = open && drawn.source.type === "erddap-picture";
                const own = crop !== null || repainted || misleading || picture;
                const url = open && !own ? legendUrl(drawn, inst, s, this.ctx.config.app) : null;
                const file = open ? legendCaption(drawn, inst, s) : null;
                const classes = drawn.source.type === "snapshot-points" ? drawn.source.classes : undefined;
                // A stand-in that draws its own colours has no scale we can show.
                const noScale = open && !own && !url && !classes && drawn !== cfg;
                const units = cfg.style?.units;
                const panelId = `leg-${inst.uid}`;
                return html`<li class=${sel ? "sel" : ""}>
                  <div class="chip">
                    <button
                      class="name"
                      aria-expanded=${open}
                      aria-controls=${panelId}
                      title=${cfg.title}
                      @click=${() => {
                        this.acc = toggleAccordion(this.acc, inst.uid);
                        if (this.acc.open === inst.uid)
                          this.ctx.store.update((st) => selectLayer(st, inst.uid));
                        this.requestUpdate();
                      }}
                    >
                      <span class="dot" aria-hidden="true" ?data-hidden=${!inst.visible}></span>
                      <span class="label">${cfg.shortTitle ?? cfg.title}</span>
                      ${inst.date ? html`<span class="badge">${inst.date}</span>` : nothing}
                    </button>
                    ${this.removeButton(inst.uid, cfg.title)}
                  </div>
                  <div id=${panelId} ?hidden=${!open}>
                    ${own ? this.ownScale(cfg, inst, crop) : nothing}
                    ${open && classes ? this.classRows(classes) : nothing}
                    ${
                      noScale
                        ? html`<p class="muted no-scale">
                            No colour scale while
                            ${serviceOf(this.ctx.config, drawn)?.shortName ?? "another service"} draws this
                            layer.
                          </p>`
                        : nothing
                    }
                    ${
                      url
                        ? html`<figure>
                            <img
                              src=${url}
                              alt=${`Colour scale for ${cfg.title}${units ? ` in ${unitFullName(this.ctx.config.units, units) ?? formatUnits(units)}` : ""}`}
                              decoding="async"
                            />
                            ${
                              units
                                ? html`<figcaption class="muted" aria-hidden="true">
                                    ${renderUnits(this.ctx.config, units)}
                                  </figcaption>`
                                : nothing
                            }
                            ${file ? html`<figcaption class="muted file">${file}</figcaption>` : nothing}
                          </figure>`
                        : nothing
                    }
                  </div>
                </li>`;
              })}
              ${user.map(
                (l) =>
                  html`<li data-user-layer=${l.id}>
                    <div class="chip">
                      <span class="name static" title=${l.note ? `${l.title}: ${l.note}` : l.title}>
                        <span class="dot" aria-hidden="true" ?data-hidden=${!l.visible}></span>
                        <span class="label">${l.title}</span>
                        <span class="badge">My data</span>
                      </span>
                      <button
                        class="icon-btn small remove"
                        aria-label=${`Remove ${l.title} from the viewer`}
                        title="Remove this layer from the viewer"
                        @click=${() => userDataTools(this.ctx.map)?.data.remove(l.id)}
                      >
                        ${icon("removeCircle")}
                      </button>
                    </div>
                  </li>`,
              )}
            </ul>`
      }
      <div
        id=${TIP_ID}
        class="tip"
        role="tooltip"
        ?data-show=${this.tip !== null}
        style=${
          this.tip
            ? `inset-inline-end:${this.tip.right}px;${this.tip.top !== null ? `inset-block-start:${this.tip.top}px` : `inset-block-end:${this.tip.bottom}px`}`
            : ""
        }
      >
        ${TIP_TEXT}
      </div>
    </section>`;
  }

  /** The colour classes of a point layer, one row each. */
  private classRows(c: PointClasses) {
    const row = (color: string, label: string, range = "") =>
      html`<li>
        <span class="swatch" style=${`background:${color}`} aria-hidden="true"></span>
        <span>${label}</span>
        ${range ? html`<span class="muted">${range}</span>` : nothing}
      </li>`;
    return html`<figure class="classes">
      ${c.title ? html`<figcaption>${c.title}</figcaption>` : nothing}
      <ul>
        ${c.breaks.map((b) => row(b.color, b.label, classRange(b, c.unit)))}
        ${c.missing ? row(c.missing.color, c.missing.label) : nothing}
      </ul>
    </figure>`;
  }

  /** Our own colour bar (cropped to `crop` if set), in place of the server's legend image. */
  private ownScale(cfg: LayerConfig, inst: LayerInstance, crop: [number, number] | null) {
    const { source } = this.ctx.active.cfgFor(cfg, inst);
    const st = effectiveStyle(cfg, inst);
    // A picture-only server has colours, range and units of its own.
    const bar = source.type === "erddap-picture" ? source.colorBar : null;
    const units = bar ? bar.units : cfg.style?.units;
    const m = buildPaletteBar({
      palette: bar
        ? { id: bar.palette, title: bar.palette, swatch: bar.stops, stops: bar.stops }
        : paletteFor(this.ctx.config.palettes, st.palette, source),
      range: bar ? [bar.min, bar.max] : st.range,
      crop,
      scale: bar?.scale ?? st.scale,
      ...(units ? { units } : {}),
      glossary: this.ctx.config.units,
      ...(bar ? {} : { bands: bandsFor(cfg) }),
    });
    if (!m) return nothing;
    return html`<figure class=${crop ? "crop" : "own"}>
      <div
        class="cropbar"
        role="img"
        aria-label=${m.ariaLabel}
        style=${`background-image:${m.gradient}`}
      ></div>
      <div class="croplabels" aria-hidden="true">
        <span>${m.minLabel}</span>${m.ticks.map(
          (t) =>
            html`<span class="tick" style=${`inset-inline-start:${(t.pos * 100).toFixed(2)}%`}
              >${t.label}</span
            >`,
        )}<span>${m.maxLabel}</span>
      </div>
      ${units ? html`<figcaption class="muted" aria-hidden="true">${renderUnits(this.ctx.config, units)}</figcaption>` : nothing}
    </figure>`;
  }

  static override styles = [
    ...CwElement.styles,
    unitStyles,
    css`
      .legend {
        display: flex;
        flex-direction: column;
        align-items: flex-end;
        gap: 4px;
        max-block-size: 50vh;
      }
      ul {
        list-style: none;
        margin: 0;
        padding: 0;
        display: grid;
        gap: 4px;
        overflow: auto;
        overscroll-behavior: contain;
        /* Shrink inside the capped .legend column so every layer row stays reachable. */
        min-block-size: 0;
        justify-items: end;
      }
      li {
        background: var(--cw-surface);
        border: 1px solid var(--cw-border);
        border-radius: 10px;
        max-inline-size: 320px;
      }
      li.sel {
        border-color: var(--cw-accent);
      }
      .classes ul {
        justify-items: start;
        overflow: visible;
      }
      .classes li {
        display: flex;
        align-items: center;
        gap: 6px;
        border: 0;
        font-size: 12px;
      }
      .swatch {
        inline-size: 12px;
        block-size: 12px;
        flex: none;
        border: 1px solid var(--cw-border);
        border-radius: 50%;
        forced-color-adjust: none;
      }
      .chip {
        display: flex;
        align-items: center;
      }
      .name {
        display: flex;
        align-items: center;
        gap: 6px;
        padding: 4px 4px 4px 10px;
        font-size: 12px;
        min-inline-size: 0;
      }
      .label {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        max-inline-size: 220px;
      }
      .dot {
        inline-size: 8px;
        block-size: 8px;
        border-radius: 50%;
        background: var(--cw-accent);
        flex: none;
      }
      .dot[data-hidden] {
        background: var(--cw-fg-muted);
      }
      .icon-btn.small {
        inline-size: 28px;
        block-size: 28px;
      }
      figure {
        margin: 0;
        padding: 0 10px 8px;
      }
      img {
        display: block;
        max-inline-size: 100%;
        /* The box is reserved at its final height so the bar settling in moves nothing (CLS). */
        block-size: min(260px, 28vh);
        min-inline-size: 72px;
        object-fit: contain;
        object-position: left top;
        background: var(--cw-legend-img-bg);
        border-radius: 4px;
      }
      .cropbar {
        block-size: 16px;
        border: 1px solid var(--cw-border);
        border-radius: 3px;
        forced-color-adjust: none;
      }
      figure.own,
      figure.crop {
        inline-size: min(280px, 70vw);
      }
      .croplabels {
        position: relative;
        display: flex;
        justify-content: space-between;
        font-size: 11px;
        font-variant-numeric: tabular-nums;
        color: var(--cw-fg-muted);
      }
      .croplabels .tick {
        position: absolute;
        transform: translateX(-50%);
      }
      .no-scale {
        margin: 0;
        padding: 0 10px 8px;
        font-size: 11px;
      }
      figcaption {
        font-size: 11px;
      }
      figcaption.file {
        overflow-wrap: anywhere;
      }
      .bar {
        display: flex;
        align-items: center;
        gap: 4px;
      }
      .close {
        background: var(--cw-surface);
        border: 1px solid var(--cw-border);
      }
      .toggle {
        font-size: 12px;
        padding: 4px 10px;
        background: var(--cw-surface);
      }
      [hidden] {
        display: none;
      }
      .name {
        cursor: pointer;
        text-align: start;
      }
      .name.static {
        cursor: default;
      }
      .name:not(.static)::after {
        content: "";
        flex: none;
        inline-size: 6px;
        block-size: 6px;
        border: solid var(--cw-fg-muted);
        border-width: 0 2px 2px 0;
        transform: rotate(45deg) translateY(-2px);
      }
      .name[aria-expanded="true"]::after {
        transform: rotate(-135deg);
      }
      .tip {
        position: fixed;
        z-index: 1000;
        max-inline-size: calc(100vw - 16px);
        padding: 6px 10px;
        border-radius: 6px;
        font-size: 12px;
        background: var(--cw-fg);
        color: var(--cw-bg);
        box-shadow: var(--cw-shadow);
        pointer-events: none;
        visibility: hidden;
        opacity: 0;
      }
      .tip[data-show] {
        visibility: visible;
        opacity: 1;
        transition: opacity 0.12s;
      }
      @media (prefers-reduced-motion: reduce) {
        .tip[data-show] {
          transition: none;
        }
      }
      @media (max-width: 640px) {
        .legend {
          max-inline-size: calc(100vw - 16px);
          max-block-size: 45vh;
        }
        li {
          max-inline-size: 100%;
        }
        .icon-btn.small,
        .toggle.btn {
          min-inline-size: 44px;
          min-block-size: 44px;
        }
        .icon-btn.small {
          inline-size: 44px;
          block-size: 44px;
        }
        .name {
          min-block-size: 44px;
          padding-block: 0;
        }
        .label {
          max-inline-size: calc(100vw - 150px);
        }
      }
    `,
  ];
}

customElements.define("cw-legend", CwLegend);
