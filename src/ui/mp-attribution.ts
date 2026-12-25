// "Source: …" line along the bottom of the map: the basemap's credit, then each visible layer's credit
// in draw order. One truncated line; click or tap expands it (the full text is also the tooltip). A credit
// with a link is a licence's condition: it always shows in full, and `--mp-attr-need` tells the controls
// above how much room it takes.
import { html, css } from "lit";
import { MpElement } from "./base";
import { formatSource, linkParts, sourceCredits } from "../core/credits";
import { fallbackAt, serviceOf } from "../core/sourceChain";
import type { AppState, LayerConfig, LayerInstance } from "../core/types";
import { userDataTools } from "../map/userData";

export class MpAttribution extends MpElement {
  static override properties = { ...MpElement.properties, expanded: { state: true } };
  declare expanded: boolean;

  constructor() {
    super();
    this.expanded = false;
  }

  protected override watches(next: AppState, prev: AppState): boolean {
    return next.basemap !== prev.basemap || next.layers !== prev.layers;
  }

  protected override watchesSources(): boolean {
    return true;
  }

  /** The credit of the service that is drawing the layer now. */
  private creditFor = (cfg: LayerConfig, inst: LayerInstance): string | undefined => {
    const { config, active } = this.ctx;
    const drawn = active.cfgFor(cfg, inst);
    const own = drawn === cfg ? cfg.attribution : fallbackAt(cfg, active.get(inst.uid).index)?.attribution;
    return own ?? serviceOf(config, drawn)?.attribution ?? cfg.attribution;
  };

  private readonly resize = new ResizeObserver(([entry]) => {
    const line = entry?.target as HTMLElement | undefined;
    if (line) this.reserve(line);
  });
  private watched: Element | null = null;

  private reserve(line: HTMLElement | null): void {
    const root = this.ctx.scope.root.style;
    if (line) root.setProperty("--mp-attr-need", `${Math.ceil(line.getBoundingClientRect().height)}px`);
    else root.removeProperty("--mp-attr-need");
  }

  private offUser: (() => void) | null = null;
  protected override updated(): void {
    const line = this.renderRoot.querySelector<HTMLElement>(".line.required");
    if (line !== this.watched) {
      this.resize.disconnect();
      this.watched = line;
      if (line) this.resize.observe(line);
      this.reserve(line);
    }
    if (this.ctx && !this.offUser)
      this.offUser = userDataTools(this.ctx.map)?.data.store.subscribe(() => this.requestUpdate()) ?? null;
  }
  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.resize.disconnect();
    this.watched = null;
    this.reserve(null);
    this.offUser?.();
    this.offUser = null;
  }

  override render() {
    const credits = sourceCredits(this.ctx.config, this.state, this.creditFor);
    // The user's own data is credited by its title (the file name) so a screenshot says where it came from.
    const mine = (userDataTools(this.ctx.map)?.data.store.get().layers ?? []).filter((l) => l.visible);
    if (mine.length) credits.push(`My data: ${mine.map((l) => l.title).join(", ")}`);
    const text = formatSource(credits);
    if (!text) return html``;
    const parts = linkParts(text);
    // Links cannot sit inside a button, and a required one must not be cut off: show the whole line.
    if (parts.some((p) => p.href))
      return html`<div class="line veil open required">
        ${parts.map((p) =>
          p.href ? html`<a href=${p.href} target="_blank" rel="noopener noreferrer">${p.text}</a>` : p.text,
        )}
      </div>`;
    return html`<button
      class=${this.expanded ? "line veil open" : "line veil"}
      aria-expanded=${this.expanded}
      title=${text}
      @click=${() => (this.expanded = !this.expanded)}
    >
      ${text}
    </button>`;
  }

  static override styles = [
    ...MpElement.styles,
    css`
      /* A strip along the bottom edge (mp-app places the host). */
      :host {
        display: block;
      }
      .line {
        display: block;
        inline-size: 100%;
        padding: 0 var(--mp-inset);
        border-radius: 0;
        font-size: 12px;
        line-height: var(--mp-attr-line);
        text-align: end;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .line::before {
        border-width: var(--mp-edge-w) 0 0;
      }
      /* Click or tap shows all of it, growing upward from the edge. */
      .line.open {
        white-space: normal;
        line-height: 1.4;
        padding-block: 5px;
        min-block-size: var(--mp-attr-line);
      }
      .line.open.required {
        min-block-size: 0;
      }
      .line a {
        color: inherit;
        overflow-wrap: anywhere;
      }
      .line:focus-visible {
        outline-offset: -2px;
      }
    `,
  ];
}

customElements.define("mp-attribution", MpAttribution);
