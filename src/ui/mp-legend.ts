// Compact legend chips for active layers (top of the draw order first). Clicking a layer's name opens
// its colour bar; only one entry is open at a time (accordion, see legendAccordion.ts).
import { isNarrow } from "./theme/size";
import { html, css, nothing, type PropertyValues } from "lit";
import { MpElement } from "./base";
import type { AppState, LayerConfig, LayerInstance, PointClasses } from "../core/types";
import { removeLayers, selectLayer } from "../core/actions";
import { legendOf, type Legend } from "../services/legend";
import { classRange } from "../services/pointClasses";
import { userDataTools } from "../map/userData";
import type { UserLayer } from "../services/userDataStore";
import { resolveUi } from "../core/ui";
import { icon } from "./icons";
import { renderUnits, unitStyles } from "./tooltip";
import { buildPaletteBar, formatUnits, unitFullName } from "./tools/paletteBar";
import { activeCrop, effectiveStyle } from "../core/layerStyle";
import { paletteFor } from "../core/palettes";
import { serviceOf } from "../core/sourceChain";
import { isRepainted } from "./registry";
import { shownText } from "../services/windowNotices";
import { sameWhen } from "../time/window";
import { initialAccordion, syncAccordion, toggleAccordion, type Accordion } from "./legendAccordion";

const TIP_DELAY_MS = 500;
const TIP_TEXT = "Remove this layer from the viewer";
const TIP_ID = "mp-legend-tip";

interface Tip {
  right: number;
  top: number | null;
  bottom: number | null;
}

export class MpLegend extends MpElement {
  static override properties = {
    ...MpElement.properties,
    collapsed: { reflect: true, type: Boolean },
    closed: { reflect: true, type: Boolean },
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
  /** Pictures of a scale that did not come. Opening the layer again asks again. */
  private readonly noPicture = new Set<string>();

  constructor() {
    super();
    this.closed = false;
    this.tip = null;
    this.collapsed = true;
  }

  protected override watches(n: AppState, p: AppState): boolean {
    return n.layers !== p.layers || n.selected !== p.selected || !sameWhen(n.when, p.when);
  }

  protected override watchesSources(): boolean {
    return true;
  }

  protected override willUpdate(changed: PropertyValues): void {
    super.willUpdate(changed);
    if (!this.initialised && this.ctx) {
      // Once, when config first arrives: later toggles by the user stick.
      this.initialised = true;
      this.collapsed = isNarrow(this.ctx.scope) || resolveUi(this.ctx.config.app).legendStartCollapsed;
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
    this.askForRoom();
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
    if (e.key === "Escape" && this.tip && this.ctx.scope.hears(e)) {
      e.stopPropagation();
      this.hideTip();
    }
  };

  private showTipSoon(btn: HTMLElement, touch = false): void {
    this.hideTip();
    this.tipByTouch = touch;
    this.tipTimer = window.setTimeout(() => {
      const r = btn.getBoundingClientRect();
      const f = this.ctx.scope.frame();
      const above = r.top - f.top > 48;
      this.tip = {
        right: Math.max(8, f.left + f.width - r.right),
        top: above ? null : r.bottom - f.top + 6,
        bottom: above ? f.top + f.height - r.top + 6 : null,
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
      return html`<button
        class="toggle btn glass alone"
        aria-expanded="false"
        @click=${() => (this.closed = false)}
      >
        Legend
      </button>`;
    return html`<section class="legend glass" aria-label="Legend">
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
          : html`<ul class="rows">
              ${layers.map((inst) => {
                const cfg = this.ctx.config.layers.get(inst.id);
                if (!cfg) return nothing;
                const sel = inst.uid === s.selected;
                const open = this.acc.open === inst.uid;
                const drawn = this.ctx.active.cfgFor(cfg, inst);
                // We draw the scale of what we paint ourselves; a crop shows in it too.
                const repainted = isRepainted(this.ctx.registry, drawn);
                const crop = open ? activeCrop(drawn, inst, repainted) : null;
                const own = crop !== null || (open && Boolean(cfg.style) && repainted);
                const { app } = this.ctx.config;
                const when = this.ctx.active.shown(cfg, inst, s);
                const badge = shownText(cfg, inst, s, this.ctx.active);
                const {
                  image: url,
                  caption,
                  classes,
                }: Legend = open && !own
                  ? legendOf(this.ctx.registry.legend(drawn.source.type), { cfg: drawn, inst, when, app })
                  : {};
                // A stand-in that draws its own colours has no scale we can show.
                const noScale = open && !own && !url && !caption && !classes && drawn !== cfg;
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
                        this.noPicture.clear();
                        if (this.acc.open === inst.uid)
                          this.ctx.store.update((st) => selectLayer(st, inst.uid));
                        this.requestUpdate();
                      }}
                    >
                      <span class="dot" aria-hidden="true" ?data-hidden=${!inst.visible}></span>
                      <span class="names">
                        <span class="label">${cfg.shortTitle ?? cfg.title}</span>
                        ${badge ? html`<span class="badge">${badge}</span>` : nothing}
                      </span>
                    </button>
                    ${this.removeButton(inst.uid, cfg.title)}
                  </div>
                  <div id=${panelId} ?hidden=${!open}>
                    ${own ? this.ownScale(cfg, inst, crop) : nothing}
                    ${classes ? this.classRows(classes) : nothing}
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
                      url && this.noPicture.has(url)
                        ? html`<p class="muted no-scale">The colour scale could not be loaded.</p>`
                        : nothing
                    }
                    ${
                      url && !this.noPicture.has(url)
                        ? html`<figure>
                            <img
                              src=${url}
                              alt=${`Colour scale for ${cfg.title}${units ? ` in ${unitFullName(this.ctx.config.units, units) ?? formatUnits(units)}` : ""}`}
                              decoding="async"
                              @error=${() => {
                                this.noPicture.add(url);
                                this.requestUpdate();
                              }}
                            />
                            ${
                              units
                                ? html`<figcaption class="muted" aria-hidden="true">
                                    ${renderUnits(this.ctx.config, units)}
                                  </figcaption>`
                                : nothing
                            }
                            ${caption ? html`<figcaption class="muted file">${caption}</figcaption>` : nothing}
                          </figure>`
                        : caption
                          ? html`<p class="muted file">${caption}</p>`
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
    const st = effectiveStyle(cfg, inst);
    const units = cfg.style?.units;
    const m = buildPaletteBar({
      palette: paletteFor(this.ctx.config.palettes, st.palette),
      range: st.range,
      crop,
      scale: st.scale,
      ...(units ? { units } : {}),
      glossary: this.ctx.config.units,
      ...(cfg.style?.bands ? { bands: cfg.style.bands } : {}),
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
    ...MpElement.styles,
    unitStyles,
    css`
      /* The shell limits the host's height; the list in it scrolls. */
      :host {
        display: flex;
        flex-direction: column;
        min-block-size: 0;
      }
      .legend,
      .alone {
        pointer-events: auto;
      }
      .legend {
        display: flex;
        flex-direction: column;
        min-block-size: 0;
        inline-size: max-content;
        max-inline-size: min(320px, 100%);
      }
      :host([collapsed]) .legend {
        border-radius: var(--mp-r-round);
      }
      ul {
        list-style: none;
        margin: 0;
        padding: 0 5px 8px;
        overflow: auto;
        overscroll-behavior: contain;
        scrollbar-width: thin;
        scrollbar-color: var(--mp-fg-muted) transparent;
        /* Shrinks inside the capped legend, so every row stays reachable. */
        min-block-size: 0;
        border-end-start-radius: var(--mp-r-card);
        border-end-end-radius: var(--mp-r-card);
      }
      .rows > li + li {
        border-block-start: 1px solid var(--mp-line);
      }
      li.sel .label {
        font-weight: 700;
      }
      .classes ul {
        padding: 0;
        overflow: visible;
      }
      .classes li {
        display: flex;
        align-items: center;
        gap: 6px;
        padding-block: 2px;
        font-size: 12.5px;
      }
      .swatch {
        inline-size: 12px;
        block-size: 12px;
        flex: none;
        border: 1px solid var(--mp-line);
        border-radius: 50%;
        forced-color-adjust: none;
      }
      .chip {
        display: flex;
        align-items: center;
        justify-content: space-between;
      }
      .name {
        display: flex;
        align-items: center;
        gap: 6px;
        min-block-size: 34px;
        padding: 4px 4px 4px 10px;
        font-size: 13px;
        min-inline-size: 0;
      }
      /* A badge that does not fit beside the name goes under it. */
      .names {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 2px 6px;
        min-inline-size: 0;
      }
      .label {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        max-inline-size: min(210px, 100cqw - 150px);
      }
      .dot {
        inline-size: 8px;
        block-size: 8px;
        border-radius: 50%;
        background: var(--mp-accent-mark);
        flex: none;
      }
      .dot[data-hidden] {
        background: none;
        border: 1px solid var(--mp-fg-muted);
      }
      .icon-btn.small {
        inline-size: 28px;
        block-size: 28px;
      }
      figure {
        margin: 0;
        padding: 0 10px 10px;
      }
      img {
        display: block;
        max-inline-size: 100%;
        /* The box is reserved at its final height so the bar settling in moves nothing (CLS). */
        block-size: min(260px, 28cqh);
        min-inline-size: 72px;
        object-fit: contain;
        object-position: left top;
        background: var(--mp-legend-img-bg);
        padding: 4px;
        border-radius: 8px;
      }
      .cropbar {
        block-size: 16px;
        border: 1px solid var(--mp-line);
        border-radius: 3px;
        forced-color-adjust: none;
      }
      figure.own,
      figure.crop {
        inline-size: min(280px, 70cqw);
      }
      .croplabels {
        position: relative;
        display: flex;
        justify-content: space-between;
        font-size: 11px;
        font-variant-numeric: tabular-nums;
        color: var(--mp-fg-muted);
      }
      .croplabels .tick {
        position: absolute;
        transform: translateX(-50%);
      }
      /* The units, under the end of the scale as in the Layers panel. */
      .croplabels + figcaption {
        text-align: end;
      }
      .no-scale {
        margin: 0;
        padding: 0 10px 10px;
        font-size: 11px;
      }
      figcaption {
        font-size: 11px;
      }
      .file {
        overflow-wrap: anywhere;
      }
      .bar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 4px 5px;
      }
      /* The shell has too little room (roomKeeper.ts): each px goes to what scrolls. */
      :host([squeezed]) .bar {
        padding-block: 0;
      }
      /* It fills a corner of the legend: a ring round it would lie on the legend's own edge. */
      .toggle:focus-visible {
        outline-offset: -4px;
      }
      .toggle {
        min-block-size: 32px;
        padding: 4px 12px;
        font-size: 13.5px;
        background: none;
        border-color: transparent;
      }
      /* In line with the rows below it. */
      :host(:not([collapsed])) .bar .toggle {
        padding-inline-start: 9px;
      }
      .alone {
        min-block-size: 40px;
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
        border: solid var(--mp-fg-muted);
        border-width: 0 2px 2px 0;
        transform: rotate(45deg) translateY(-2px);
      }
      .name[aria-expanded="true"]::after {
        transform: rotate(-135deg);
      }
      .tip {
        position: fixed;
        z-index: 1000;
        max-inline-size: calc(100cqw - 16px);
        pointer-events: none;
        visibility: hidden;
        opacity: 0;
      }
      .tip[data-show] {
        visibility: visible;
        opacity: 1;
        transition: opacity calc(0.12s * var(--mp-motion));
      }
      @media (pointer: coarse) {
        .icon-btn.small {
          inline-size: 44px;
          block-size: 44px;
        }
        .toggle,
        .name {
          min-block-size: 44px;
        }
      }
    `,
  ];
}

customElements.define("mp-legend", MpLegend);
