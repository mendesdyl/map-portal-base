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
    const root = document.documentElement.style;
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
      return html`<div class="line open required">
        ${parts.map((p) =>
          p.href ? html`<a href=${p.href} target="_blank" rel="noopener noreferrer">${p.text}</a>` : p.text,
        )}
      </div>`;
    return html`<button
      class=${this.expanded ? "line open" : "line"}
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
      /* Bottom-right, only as wide as the text, capped at the space available (mp-app places the host). */
      :host {
        display: block;
        max-inline-size: 100%;
      }
      .line {
        display: block;
        box-sizing: border-box;
        inline-size: max-content;
        max-inline-size: 100%;
        margin-inline-start: auto;
        padding: 0 8px;
        font-size: 11px;
        line-height: calc(var(--mp-attr-line) - 1px);
        text-align: end;
        color: var(--mp-fg);
        background: var(--mp-glass);
        -webkit-backdrop-filter: blur(6px);
        backdrop-filter: blur(6px);
        border-block-start: 1px solid var(--mp-border);
        border-inline-start: 1px solid var(--mp-border);
        border-start-start-radius: 8px;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      /* Tap or click shows all of it, wrapped, growing upward from the corner. */
      .line.open {
        white-space: normal;
        line-height: 1.4;
        padding-block: 3px;
        min-block-size: var(--mp-attr-line);
        max-inline-size: min(100%, 44em);
      }
      /* Always there, so as few lines as the window allows. */
      .line.open.required {
        max-inline-size: 100%;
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
