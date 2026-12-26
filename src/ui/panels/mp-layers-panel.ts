// Layer catalogue: search box over a collapsible tree built from layertree.json.
import { html, css, nothing, type TemplateResult } from "lit";
import { MpElement } from "../base";
import type { AppState, LayerConfig, LayerInstance, LayerTreeNode, When } from "../../core/types";
import { toggleLayer } from "../../core/actions";
import { ancestorsOf } from "../../core/layerTree";
import { groupTitles, searchLayers } from "../../core/search";
import { layerVia } from "../../core/sourceChain";
import { checkAvailability } from "../../services/availability";
import { sameWhen } from "../../time/window";
import { icon } from "../icons";
import { layerToolsStyles, renderLayerTools, renderViaBadge } from "../layerCardTools";
import { hasInfo, openInfo } from "../tools/infoDialog";
import { LOW } from "../theme/size";
import { renderVersionTag, versionTagStyles } from "../versionTag";
import "../mp-date-tag";
import "../tools/mp-palette-bar";
import type { MpActiveSection } from "./mp-active-section";
import "./mp-active-section";

export class MpLayersPanel extends MpElement {
  static override properties = {
    ...MpElement.properties,
    query: { state: true },
    unavailable: { state: true },
  };
  declare query: string;
  /** layer id → reason, from runtime availability checks (e.g. a missing snapshot). */
  declare unavailable: Map<string, string>;
  private groups: Map<string, string[]> | null = null;
  /** The window that the availability was last asked for. */
  private checkedFor: When | undefined;
  /** Tree nodes opened for the layers active when the panel first rendered; fixed for this instance. */
  private autoOpen: Set<string> | null = null;
  private revealed = false;

  constructor() {
    super();
    this.query = "";
    this.unavailable = new Map();
  }

  /** Ask each family that can know (snapshots) whether its layers can be shown right now. */
  protected override updated(): void {
    this.showSelected();
    if (!this.ctx || sameWhen(this.checkedFor, this.state.when)) return;
    const { when } = this.state;
    this.checkedFor = when;
    const { config, registry, snapshots, report } = this.ctx;
    const env = { app: config.app, snapshots, when };
    const todo = [...config.layers.values()].filter(
      (l) => l.status !== "unavailable" && registry.availability(l.source.type),
    );
    for (const l of todo)
      // Each on its own: one that takes long keeps nothing from the others.
      void checkAvailability(registry.availability(l.source.type), l, env, report).then((reason) => {
        // An answer about an earlier window says nothing about this one.
        if (this.checkedFor !== when || (this.unavailable.get(l.id) ?? null) === reason) return;
        const next = new Map(this.unavailable);
        if (reason) next.set(l.id, reason);
        else next.delete(l.id);
        this.unavailable = next;
      });
  }

  /** Once, after the first render: scroll the selected (else newest) active layer's row into view. */
  private showSelected(): void {
    if (this.revealed || !this.ctx) return;
    this.revealed = true;
    const tree = this.renderRoot.querySelector(".tree");
    const list = this.renderRoot.querySelector(".scroll");
    // In a low portal the panel scrolls as one: its title and the search field would go out of view.
    if (!tree || !list || getComputedStyle(list).overflowY === "visible") return;
    const inList = new Set<string>();
    for (const el of tree.querySelectorAll<HTMLElement>("button.pick[aria-pressed=true]")) {
      if (el.dataset.layer) inList.add(el.dataset.layer);
    }
    const pinnable = this.state.layers.filter((l) => !l.when && inList.has(l.id));
    const target = pinnable.find((l) => l.uid === this.state.selected) ?? pinnable.at(-1);
    if (!target) return;
    const row = [...tree.querySelectorAll<HTMLElement>("button.pick[aria-pressed=true]")]
      .find((el) => el.dataset.layer === target.id)
      ?.closest("li");
    if (!row) return;
    const bar = row.querySelector<HTMLElement & { updateComplete?: Promise<unknown> }>("mp-palette-bar");
    void (bar?.updateComplete ?? Promise.resolve()).then(() =>
      requestAnimationFrame(() => row.scrollIntoView({ block: "nearest" })),
    );
  }

  protected override watches(n: AppState, p: AppState): boolean {
    return n.layers !== p.layers || !sameWhen(n.when, p.when);
  }

  protected override watchesSources(): boolean {
    return true;
  }

  focusFirst(): void {
    // On touch screens focusing the search box pops up the keyboard over the list: leave focus on
    // the button that opened the panel there.
    if (window.matchMedia?.("(pointer: coarse)").matches) return;
    this.renderRoot.querySelector<HTMLInputElement>("input[type=search]")?.focus();
  }

  /** The shell asks for a section of this panel (the "Active layers" button). */
  reveal(section: string): boolean {
    if (section !== "active") return false;
    return this.renderRoot.querySelector<MpActiveSection>("mp-active-section")?.reveal() ?? false;
  }

  /** The instance that is not pinned of each layer that is in the map, by layer id. */
  private instances(): Map<string, LayerInstance> {
    const m = new Map<string, LayerInstance>();
    for (const l of this.state.layers) if (!l.when && !m.has(l.id)) m.set(l.id, l);
    return m;
  }

  private row(cfg: LayerConfig, inst: LayerInstance | undefined): TemplateResult {
    const on = inst !== undefined;
    const reason = this.unavailable.get(cfg.id);
    const disabled = cfg.status === "unavailable" || (reason !== undefined && !on);
    const source = inst ? this.ctx.active.get(inst.uid) : null;
    // Gone everywhere, unless a service draws it after all (the last check can be a few hours old).
    const noData =
      this.ctx.coverage.of(cfg, this.state.when, this.ctx.active.clock(inst?.uid)).none &&
      source?.status !== "ok";
    const toggle = () => {
      this.ctx.store.update((s) => toggleLayer(s, (i) => this.ctx.config.layers.get(i), cfg.id));
      // Nothing will appear on the map: say why at once.
      if (!on && noData) openInfo(this.ctx, cfg, undefined, { explain: true });
    };
    return html`<li class=${on ? "row on" : "row"}>
      <button
        type="button"
        class="pick"
        data-layer=${cfg.id}
        aria-pressed=${on ? "true" : "false"}
        aria-label=${`Show ${cfg.title} on map`}
        title=${reason ?? cfg.statusNote ?? cfg.title}
        ?disabled=${disabled}
        @click=${toggle}
      >
        ${on ? icon("visible") : icon("eyeOutline")}
        <span class="name">${cfg.title}</span>
      </button>
      ${
        reason
          ? html`<span class="badge unavailable" title=${reason}>unavailable</span>`
          : cfg.status !== "active" && cfg.status !== "ended"
            ? html`<span class=${`badge ${cfg.status}`} title=${cfg.statusNote ?? ""}>${cfg.status}</span>`
            : nothing
      }
      ${
        hasInfo(cfg)
          ? html`<button
              type="button"
              class=${noData ? "icon-btn info no-data" : "icon-btn info"}
              aria-label=${`Layer description: ${cfg.title}${noData ? " (no data available)" : ""}`}
              title=${noData ? "No data available: see why in the layer description" : "Layer description"}
              @click=${(e: Event) => {
                e.stopPropagation();
                openInfo(this.ctx, cfg, inst?.uid, { explain: noData });
              }}
            >
              ${icon("info")}
            </button>`
          : nothing
      }
      <div
        class=${disabled ? "meta" : "meta can-toggle"}
        @click=${(e: Event) => {
          // The empty part of this line is still the row; the tags in it have their own use.
          if (!disabled && e.target === e.currentTarget) toggle();
        }}
      >
        ${renderVersionTag(layerVia(cfg, source?.index ?? 0))}
        <mp-date-tag .ctx=${this.ctx} .layer=${cfg} .inst=${inst}></mp-date-tag>
        ${inst ? renderViaBadge(this.ctx, inst, cfg) : nothing}
      </div>
      ${on ? html`<mp-palette-bar .ctx=${this.ctx} .layerId=${cfg.id}></mp-palette-bar>` : nothing}
      ${
        // The row's own (i) button already opens the layer description, so the tool row leaves it out.
        inst ? renderLayerTools(this.ctx, inst, cfg, { omit: hasInfo(cfg) ? ["info"] : [] }) : nothing
      }
    </li>`;
  }

  private node(n: LayerTreeNode, insts: Map<string, LayerInstance>, depth: number): TemplateResult {
    const count = countActive(n, insts);
    return html`<details ?open=${n.open || this.autoOpen?.has(n.id) || false} class=${`depth-${depth}`}>
      <summary>
        <span>${n.title}</span>
        ${count ? html`<span class="count" aria-label=${`${count} active`}>${count}</span>` : nothing}
      </summary>
      ${n.children?.length ? n.children.map((c) => this.node(c, insts, depth + 1)) : nothing}
      ${
        n.layers?.length
          ? html`<ul>
              ${n.layers.map((lid) => {
                const cfg = this.ctx.config.layers.get(lid);
                return cfg ? this.row(cfg, insts.get(lid)) : nothing;
              })}
            </ul>`
          : nothing
      }
    </details>`;
  }

  override render() {
    const { config } = this.ctx;
    const insts = this.instances();
    const active = new Set(insts.keys());
    this.autoOpen ??= ancestorsOf(config.tree, active);
    this.groups ??= groupTitles(config.tree);
    const results = this.query.trim() ? searchLayers(config.layers.values(), this.query, this.groups) : null;
    return html`
      <div class="search">
        ${icon("search")}
        <label class="visually-hidden" for="q">Search layers</label>
        <input
          id="q"
          type="search"
          placeholder="Search ${config.layers.size} layers"
          .value=${this.query}
          @input=${(e: Event) => (this.query = (e.target as HTMLInputElement).value)}
        />
      </div>
      <div class="scroll">
        ${
          results
            ? html`<p class="muted hint" role="status">
                  ${results.length} result${results.length === 1 ? "" : "s"}
                </p>
                <ul class="results">
                  ${results.map((l) => this.row(l, insts.get(l.id)))}
                </ul>`
            : config.tree.length
              ? html`<div class="tree">${config.tree.map((n) => this.node(n, insts, 0))}</div>`
              : html`<p class="muted hint">No layers configured.</p>`
        }
      </div>
      <mp-active-section .ctx=${this.ctx}></mp-active-section>
    `;
  }

  static override styles = [
    ...MpElement.styles,
    css`
      /* The search field and the section for active layers stay in place; what is between them scrolls. */
      :host {
        flex: 0 1 auto;
        min-block-size: 0;
        display: flex;
        flex-direction: column;
      }
      .search {
        flex: none;
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 2px 16px 10px;
      }
      .search input {
        flex: 1;
        min-inline-size: 0;
        border-radius: var(--mp-r-round);
        padding-inline: 14px;
      }
      /* Gives way long before the active layers do. */
      .scroll {
        flex: 0 1000 auto;
        min-block-size: 110px;
        overflow: auto;
        overscroll-behavior: contain;
        scrollbar-width: thin;
        scrollbar-color: var(--mp-fg-muted) transparent;
        scrollbar-gutter: stable;
        padding-block-end: 8px;
      }
      mp-active-section {
        flex: 0 1 auto;
        min-block-size: 0;
      }
      /* In a low portal all of the panel scrolls as one (mp-app.ts). */
      @container ${LOW} {
        :host {
          display: block;
        }
        .scroll {
          min-block-size: 0;
          overflow: visible;
        }
      }
      .hint {
        padding: 4px 16px;
        margin: 0;
        font-size: 12px;
      }
      ul {
        list-style: none;
        margin: 0;
        padding: 0 8px 4px 16px;
      }
      .results {
        padding-inline-start: 8px;
      }
      details + details {
        border-block-start: 1px solid var(--mp-line);
      }
      details details {
        border: 0;
        margin-inline-start: 12px;
      }
      summary {
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 10px 16px;
        cursor: pointer;
        font-weight: 600;
        font-size: 14px;
        list-style: none;
      }
      summary::-webkit-details-marker {
        display: none;
      }
      summary::before {
        content: "";
        inline-size: 6px;
        block-size: 6px;
        border: solid var(--mp-fg-muted);
        border-width: 0 2px 2px 0;
        transform: rotate(-45deg);
        transition: transform calc(100ms * var(--mp-motion));
      }
      details[open] > summary::before {
        transform: rotate(45deg);
      }
      summary:hover {
        background: var(--mp-hover);
      }
      .count {
        margin-inline-start: auto;
        min-inline-size: 20px;
        padding: 0 6px;
        border-radius: var(--mp-r-round);
        background: var(--mp-accent);
        color: var(--mp-on-accent);
        font-size: 11px;
        text-align: center;
      }
      .row {
        display: grid;
        grid-template-columns: minmax(0, 1fr) auto auto;
        align-items: center;
        column-gap: 8px;
        padding: 1px 6px;
        border-radius: var(--mp-r-field);
        font-size: 13.5px;
        scroll-margin-block: 8px;
      }
      .row:hover {
        background: var(--mp-hover);
      }
      .row.on,
      .row.on:hover {
        --mp-fg-muted: var(--mp-fg); /* on the accent, small text needs the full colour */
        background: var(--mp-accent-bg);
      }
      /* The view toggle: eye plus name in one button, so the whole of it is the click target; the
         (i) button and the colour bar are separate controls beside and below it. */
      .row .pick {
        grid-column: 1;
        grid-row: 1;
        min-inline-size: 0;
        display: flex;
        align-items: center;
        gap: 8px;
        align-self: stretch;
        padding: 4px 0;
        border: 0;
        background: none;
        color: inherit;
        font: inherit;
        text-align: start;
        cursor: pointer;
        line-height: 1.3;
        overflow-wrap: anywhere;
      }
      .row .pick svg.icon {
        flex: none;
        inline-size: 18px;
        block-size: 18px;
        color: var(--mp-fg-muted);
      }
      .row.on .pick svg.icon {
        color: var(--mp-accent-mark);
      }
      .row.on .pick .name {
        font-weight: 600;
      }
      .row .pick:disabled {
        cursor: default;
        color: var(--mp-fg-muted);
      }
      /* A status word, unlike the badges with a date elsewhere. */
      .row .badge {
        text-transform: uppercase;
        letter-spacing: 0.03em;
        grid-column: 2;
        grid-row: 1;
      }
      /* The info button always takes the last column of the first line, badge or not. */
      .row .info {
        grid-column: 3;
        grid-row: 1;
        inline-size: 24px;
        block-size: 24px;
        flex: none;
      }
      .row .info svg.icon {
        inline-size: 16px;
        block-size: 16px;
      }
      /* Red enough to notice, no louder than the others; the date tag and the label say it in words. */
      .row .info.no-data {
        color: var(--mp-error);
      }
      /* Under the name, lined up with it (eye 18px + 8px gap). Takes no room when empty. */
      .row .meta {
        grid-column: 1 / -1;
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 0 6px;
        padding-inline-start: 26px;
        margin-block-start: -4px;
      }
      .row .meta.can-toggle {
        cursor: pointer;
      }
      .row .meta > .version,
      .row .meta > .via {
        margin-block-end: 4px;
      }
      /* The colour bar and the tool row take full-width lines of their own below; a hidden bar
         leaves no gap. */
      .row mp-palette-bar,
      .row .layer-tools {
        grid-column: 1 / -1;
      }
      .row .layer-tools {
        padding-block-end: 4px;
      }
      @media (pointer: coarse) {
        .row .pick {
          min-block-size: 44px;
        }
        .row .pick svg.icon {
          inline-size: 22px;
          block-size: 22px;
        }
        .row .meta {
          padding-inline-start: 30px;
        }
        .row .info {
          inline-size: 42px;
          block-size: 42px;
        }
        .row .info svg.icon {
          inline-size: 20px;
          block-size: 20px;
        }
      }
      ${layerToolsStyles}
      ${versionTagStyles}
    `,
  ];
}

function countActive(n: LayerTreeNode, active: ReadonlyMap<string, unknown>): number {
  return (
    (n.layers ?? []).filter((id) => active.has(id)).length +
    (n.children ?? []).reduce((a, c) => a + countActive(c, active), 0)
  );
}

customElements.define("mp-layers-panel", MpLayersPanel);
