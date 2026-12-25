// "On the map" section pinned to the bottom of the Layers panel: the active layer instances (study
// copies included) in draw order, top of the map first. Collapsed it is one header line; expanded it
// lists a card per instance with drag / Alt+Arrow reorder, hide, remove, opacity, the palette bar and
// the shared tool row (Edit palette, study layer, info, download, cart).
// The open state is a browser preference (localStorage), never the URL; the config sets the default.
import { html, css, nothing, type PropertyValues } from "lit";
import { CwElement } from "../base";
import type { AppState } from "../../core/types";
import { clearLayers, moveLayer, removeLayers, selectLayer, updateLayer } from "../../core/actions";
import { resolveUi } from "../../core/ui";
import { formatLatest } from "../../services/latestDates";
import { layerVia } from "../../core/sourceChain";
import { renderVersionTag, versionTagStyles } from "../versionTag";
import "../cw-date-tag";
import { icon } from "../icons";
import { layerToolsStyles, renderLayerTools, renderViaBadge } from "../layerCardTools";
import { startDrag } from "../tools/dragReorder";
import { UserDataElement } from "../tools/userDataBase";
import {
  ACTIVE_OPEN_KEY,
  altMoveTarget,
  displayOrder,
  drawIndexOf,
  listMaxHeightCss,
  resolveOpen,
} from "./activeSectionLogic";
import "../tools/studyLayer";
import "../tools/infoDialog";
import "../tools/cw-palette-bar";
import "../tools/cw-userdata-active";

/** Detail of the window event `cw-reveal` the shell sends when a rail button asks to show a section. */
export interface RevealDetail {
  panel: string;
  section: string;
  /** Set by the section that handled the request, so the shell knows not to focus something else. */
  handled?: boolean;
}

const REMOVE_TIP = "Remove this layer from the viewer";

export class CwActiveSection extends UserDataElement {
  static override properties = { ...CwElement.properties, expanded: { state: true } };
  declare expanded: boolean;
  private initialised = false;

  constructor() {
    super();
    this.expanded = false;
  }

  // UserDataElement re-renders on the user-data store; this also follows the app state.
  protected override watches(n: AppState, p: AppState): boolean {
    return n.layers !== p.layers || n.selected !== p.selected;
  }

  protected override willUpdate(changed: PropertyValues): void {
    super.willUpdate(changed);
    if (!this.initialised && this.ctx) {
      this.initialised = true;
      let saved: string | null = null;
      try {
        saved = localStorage.getItem(ACTIVE_OPEN_KEY);
      } catch {
        /* storage blocked: use the default */
      }
      this.expanded = resolveOpen(saved, resolveUi(this.ctx.config.app).activeLayersStartExpanded);
    }
  }

  override connectedCallback(): void {
    super.connectedCallback();
    window.addEventListener("cw-reveal", this.onReveal as EventListener);
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    window.removeEventListener("cw-reveal", this.onReveal as EventListener);
  }

  protected override watchesSources(): boolean {
    return true;
  }

  private count(): number {
    return this.state.layers.length + this.userLayers.length;
  }

  private setExpanded(on: boolean): void {
    this.expanded = on;
    try {
      localStorage.setItem(ACTIVE_OPEN_KEY, on ? "1" : "0");
    } catch {
      /* storage blocked: the choice lasts for this page only */
    }
  }

  /** A rail button asked for this section: expand it, scroll it into view and focus its header. */
  private onReveal = (e: CustomEvent<RevealDetail>) => {
    const d = e.detail;
    if (d?.section !== "active" || !this.count()) return;
    d.handled = true;
    if (!this.expanded) this.setExpanded(true);
    void this.updateComplete.then(() => {
      const head = this.renderRoot.querySelector<HTMLElement>("button.toggle");
      if (!head) return;
      head.scrollIntoView({ block: "nearest" });
      head.focus();
    });
  };

  private patch(uid: string, p: { visible?: boolean; opacity?: number }) {
    this.ctx.store.update((s) => updateLayer(s, uid, p));
  }

  /** Alt+ArrowUp/Down on the handle or title moves the layer; focus stays on the same control. */
  private onReorderKey(e: KeyboardEvent, uid: string, focus: string) {
    if (!e.altKey) return;
    const n = this.state.layers.length;
    const from = this.state.layers.findIndex((l) => l.uid === uid);
    const to = altMoveTarget(n, from, e.key);
    if (to === null) return;
    e.preventDefault();
    if (to !== from) this.ctx.store.update((s) => moveLayer(s, uid, to));
    void this.updateComplete.then(() =>
      this.renderRoot.querySelector<HTMLElement>(`li[data-uid="${uid}"] ${focus}`)?.focus(),
    );
  }

  private onDragStart(e: PointerEvent, uid: string, displayIndex: number) {
    const list = this.renderRoot.querySelector<HTMLElement>("ol.cards");
    if (!list) return;
    const n = this.state.layers.length;
    const scroller = this.renderRoot.querySelector<HTMLElement>(".list") ?? undefined;
    startDrag(
      e,
      list,
      displayIndex,
      (to) => this.ctx.store.update((s) => moveLayer(s, uid, drawIndexOf(n, to))),
      scroller,
    );
  }

  private card(inst: AppState["layers"][number], displayIndex: number) {
    const cfg = this.ctx.config.layers.get(inst.id);
    if (!cfg) return nothing;
    const sel = inst.uid === this.state.selected;
    const titleId = `t-${inst.uid}`;
    const opId = `op-${inst.uid}`;
    const lt = this.ctx.latest.latestFor(inst.id);
    const name = inst.date ? `${cfg.title} (${inst.date})` : cfg.title;
    const pct = Math.round(inst.opacity * 100);
    return html`<li data-uid=${inst.uid} class=${sel ? "sel" : ""}>
      <div class="head">
        <button
          type="button"
          class="icon-btn handle"
          data-handle
          aria-label=${`Reorder ${name}`}
          aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
          title="Drag to reorder, or press Alt+Up / Alt+Down"
          @pointerdown=${(e: PointerEvent) => this.onDragStart(e, inst.uid, displayIndex)}
          @keydown=${(e: KeyboardEvent) => this.onReorderKey(e, inst.uid, "[data-handle]")}
        >
          ${icon("drag")}
        </button>
        <button
          type="button"
          class="title"
          id=${titleId}
          aria-pressed=${sel}
          aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
          @click=${() => this.ctx.store.update((st) => selectLayer(st, inst.uid))}
          @keydown=${(e: KeyboardEvent) => this.onReorderKey(e, inst.uid, ".title")}
        >
          ${cfg.title} ${inst.date ? html`<span class="badge">${inst.date}</span>` : nothing}
        </button>
        <button
          type="button"
          class="icon-btn"
          data-act="visible"
          aria-label=${inst.visible ? `Hide ${name}` : `Show ${name}`}
          title=${inst.visible ? "Hide (keep it in the list)" : "Show on the map"}
          @click=${() => this.patch(inst.uid, { visible: !inst.visible })}
        >
          ${icon(inst.visible ? "visible" : "hidden")}
        </button>
        <button
          type="button"
          class="icon-btn"
          data-act="remove"
          aria-label=${`Remove ${name}`}
          title=${REMOVE_TIP}
          @click=${() => this.ctx.store.update((st) => removeLayers(st, [inst.uid]))}
        >
          ${icon("removeCircle")}
        </button>
      </div>
      <div class="latest">
        ${renderVersionTag(layerVia(cfg, this.ctx.active.get(inst.uid).index))}
        <cw-date-tag
          .ctx=${this.ctx}
          .layer=${cfg}
          .date=${inst.date}
          .fallbackText=${lt ? `Latest: ${formatLatest(lt)}` : undefined}
        ></cw-date-tag>
        ${renderViaBadge(this.ctx, inst, cfg)}
      </div>
      <cw-palette-bar .ctx=${this.ctx} .layerId=${inst.id} .uid=${inst.uid}></cw-palette-bar>
      <div class="foot">
        ${renderLayerTools(this.ctx, inst, cfg)}
        <div class="opacity">
          <label for=${opId}>Opacity</label>
          <input
            id=${opId}
            type="range"
            min="0"
            max="100"
            .value=${String(pct)}
            @input=${(e: Event) =>
              this.patch(inst.uid, { opacity: Number((e.target as HTMLInputElement).value) / 100 })}
          />
          <output for=${opId}>${pct}%</output>
        </div>
      </div>
    </li>`;
  }

  override render() {
    const s = this.state;
    const n = this.count();
    this.hidden = n === 0;
    if (!n) return nothing;
    const { activeLayersMaxHeightFraction } = resolveUi(this.ctx.config.app);
    const open = this.expanded;
    return html`<div class="bar">
        <button
          type="button"
          class="toggle"
          aria-expanded=${open}
          aria-controls="on-map-list"
          @click=${() => this.setExpanded(!open)}
        >
          ${icon(open ? "expandMore" : "expandLess")}
          <span>On the map (${n})</span>
        </button>
        ${
          open && s.layers.length
            ? html`<button type="button" class="btn small" @click=${() => this.ctx.store.update(clearLayers)}>
                Remove all
              </button>`
            : nothing
        }
      </div>
      <div
        id="on-map-list"
        class="list"
        ?hidden=${!open}
        style=${`max-block-size:${listMaxHeightCss(activeLayersMaxHeightFraction)}`}
      >
        ${
          s.layers.length
            ? html`<ol class="cards">
                ${displayOrder(s.layers).map(({ item }, displayIndex) => this.card(item, displayIndex))}
              </ol>`
            : nothing
        }
        <cw-userdata-active .ctx=${this.ctx}></cw-userdata-active>
      </div>`;
  }

  static override styles = [
    ...CwElement.styles,
    layerToolsStyles,
    versionTagStyles,
    css`
      :host {
        display: block;
        position: sticky;
        inset-block-end: 0;
        z-index: 2;
        /* The Layers panel pads its own bottom; keep the footer flush with the scroller's edge. */
        margin-block-end: -16px;
        background: var(--cw-surface-2);
        border-block-start: 1px solid var(--cw-border);
        box-shadow: 0 -4px 8px -4px rgb(0 0 0 / 0.18);
      }
      :host([hidden]) {
        display: none;
      }
      .bar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 2px 8px 2px 4px;
      }
      .toggle {
        display: flex;
        align-items: center;
        gap: 6px;
        flex: 1;
        min-block-size: 36px;
        padding: 0 8px;
        font-weight: 600;
        text-align: start;
      }
      .toggle svg {
        color: var(--cw-fg-muted);
      }
      .btn.small {
        font-size: 12px;
        padding: 4px 10px;
      }
      .list {
        overflow: auto;
        overscroll-behavior: contain;
        scrollbar-width: thin;
        scrollbar-color: var(--cw-fg-muted) transparent;
        border-block-start: 1px solid var(--cw-border-soft);
      }
      .list[hidden] {
        display: none;
      }
      ol.cards {
        list-style: none;
        margin: 0;
        padding: 6px 8px 6px;
        display: grid;
        gap: 6px;
      }
      li {
        border: 1px solid var(--cw-border);
        border-radius: 10px;
        padding: 2px 4px 4px;
        background: var(--cw-surface);
        min-inline-size: 0;
      }
      li.sel {
        border-color: var(--cw-accent);
      }
      li[data-dragging] {
        opacity: 0.5;
      }
      li[data-drop="before"] {
        box-shadow: 0 -3px 0 var(--cw-accent);
      }
      li[data-drop="after"] {
        box-shadow: 0 3px 0 var(--cw-accent);
      }
      .handle {
        touch-action: none;
        cursor: grab;
      }
      .head {
        display: flex;
        align-items: center;
      }
      .head .icon-btn {
        inline-size: 30px;
        block-size: 30px;
        flex: none;
      }
      @media (pointer: coarse) {
        .head .icon-btn,
        .layer-tools .icon-btn {
          inline-size: 44px;
          block-size: 44px;
        }
        .toggle {
          min-block-size: 44px;
        }
      }
      .title {
        flex: 1;
        min-inline-size: 0;
        text-align: start;
        font-size: 13px;
        padding: 4px;
        line-height: 1.3;
        overflow-wrap: anywhere;
      }
      .latest {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 0 6px;
        padding-inline: 8px;
      }
      .latest > .version,
      .latest > .via {
        margin-block-end: 4px;
      }
      cw-palette-bar {
        --cw-palette-bar-inset: 8px;
      }
      .foot {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 0 8px;
      }
      .opacity {
        display: flex;
        align-items: center;
        gap: 6px;
        flex: 1 1 140px;
        padding: 0 4px;
        font-size: 12px;
      }
      .opacity input {
        flex: 1;
        min-inline-size: 0;
      }
      output {
        inline-size: 4ch;
        text-align: end;
        font-variant-numeric: tabular-nums;
      }
    `,
  ];
}

customElements.define("cw-active-section", CwActiveSection);
