// Toolkit: modules from public/config/toolkit.json.
//   services / info: layers to add to the map, text and links
//   links: directory links
// The chosen module is remembered while the page is open (the drawer removes a closed panel from the DOM).
import { css, html, nothing, type TemplateResult } from "lit";
import { CwElement } from "../base";
import type { AppState, LayerConfig, ToolkitLayerRef, ToolkitModule } from "../../core/types";
import { toggleLayer } from "../../core/actions";
import { icon } from "../icons";

let lastModule: string | null = null;

const ext = (href: string, text: string) =>
  html`<a href=${href} target="_blank" rel="noopener"
    >${text}<span class="visually-hidden"> (opens in a new tab)</span>${icon("external")}</a
  >`;

export class CwToolkitPanel extends CwElement {
  static override properties = {
    ...CwElement.properties,
    module: { state: true },
  };
  declare module: string | null;

  constructor() {
    super();
    this.module = lastModule;
  }

  protected override watches(n: AppState, p: AppState): boolean {
    return n.layers !== p.layers;
  }

  focusFirst(): void {
    this.renderRoot.querySelector<HTMLElement>("select, button, input")?.focus();
  }

  private get modules(): ToolkitModule[] {
    return this.ctx.config.toolkit?.modules ?? [];
  }

  private get current(): ToolkitModule | undefined {
    return this.modules.find((m) => m.id === this.module) ?? this.modules[0];
  }

  private layerActive(id: string): boolean {
    return this.state.layers.some((l) => l.id === id);
  }

  private toggle(id: string): void {
    this.ctx.store.update((s) => toggleLayer(s, (i) => this.ctx.config.layers.get(i), id));
  }

  private layerRow(ref: ToolkitLayerRef): TemplateResult | typeof nothing {
    const cfg: LayerConfig | undefined = this.ctx.config.layers.get(ref.layer);
    if (!cfg) return nothing;
    const on = this.layerActive(cfg.id);
    const note = ref.note ?? cfg.description;
    return html`<li>
      <label class="check">
        <input type="checkbox" .checked=${on} @change=${() => this.toggle(cfg.id)} />
        <span>${cfg.title}</span>
      </label>
      ${note ? html`<p class="note">${note}</p>` : nothing}
      ${cfg.statusNote ? html`<p class="note">${cfg.statusNote}</p>` : nothing}
    </li>`;
  }

  private layerList(refs: ToolkitLayerRef[] | undefined) {
    return refs?.length
      ? html`<ul class="plain">
          ${refs.map((r) => this.layerRow(r))}
        </ul>`
      : nothing;
  }

  private linkList(m: { links?: { name: string; url: string; description?: string }[] }) {
    return m.links?.length
      ? html`<ul class="plain links">
          ${m.links.map(
            (l) =>
              html`<li>
                ${ext(l.url, l.name)}${l.description ? html`<span class="note"> ${l.description}</span>` : nothing}
              </li>`,
          )}
        </ul>`
      : nothing;
  }

  private paragraphs(ps: string[] | undefined) {
    return ps?.map((p) => html`<p>${p}</p>`) ?? nothing;
  }

  // ----- render -----

  private body(m: ToolkitModule) {
    switch (m.type) {
      case "services":
      case "info":
        return html`${this.paragraphs(m.paragraphs)}${this.layerList(m.layers)}${this.linkList(m)}`;
      case "links":
        return html`${this.paragraphs(m.paragraphs)}${this.linkList(m)}`;
    }
  }

  override render() {
    const m = this.current;
    if (!m) return html`<p class="note">No toolkit modules are configured.</p>`;
    return html`<label class="field top"
        >Choose a toolkit module
        <select
          id="tk-module"
          @change=${(e: Event) => {
            this.module = lastModule = (e.target as HTMLSelectElement).value;
          }}
        >
          ${this.modules.map((x) => html`<option value=${x.id} ?selected=${x.id === m.id}>${x.title}</option>`)}
        </select>
      </label>
      ${m.summary ? html`<p class="note">${m.summary}</p>` : nothing}
      <div class="module" data-module=${m.id}>${this.body(m)}</div>`;
  }

  static override styles = [
    ...CwElement.styles,
    css`
      :host {
        display: block;
        padding: 8px 16px 16px;
        font-size: 14px;
        line-height: 1.45;
      }
      p {
        margin: 6px 0;
      }
      .note {
        color: var(--cw-fg-muted);
        font-size: 13px;
        margin: 2px 0 6px;
      }
      .field {
        display: grid;
        gap: 4px;
        margin-block: 6px;
      }
      .field select {
        inline-size: 100%;
        min-inline-size: 0;
      }
      ul.plain {
        list-style: none;
        margin: 6px 0;
        padding: 0;
        display: grid;
        gap: 6px;
      }
      .check {
        display: flex;
        gap: 8px;
        align-items: flex-start;
        min-block-size: 32px;
        align-items: center;
      }
      .check input {
        inline-size: 18px;
        block-size: 18px;
        accent-color: var(--cw-accent);
      }
      a {
        color: var(--cw-accent);
      }
      .links a,
      .module a {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        min-block-size: 28px;
      }
      a svg.icon {
        inline-size: 14px;
        block-size: 14px;
      }
    `,
  ];
}

customElements.define("cw-toolkit-panel", CwToolkitPanel);
