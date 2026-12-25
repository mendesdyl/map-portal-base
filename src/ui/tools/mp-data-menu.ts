// Download menu for one layer: each of its downloads (config `downloads`) for the selected date and extent,
// with Download, Copy URL and Add to cart. A floating dialog next to the button on wide screens, a bottom
// sheet on phones.
import { html, css, nothing } from "lit";
import { MpElement } from "../base";
import type { LayerConfig, LayerInstance } from "../../core/types";
import { icon } from "../icons";
import "./mp-extent-setting";
import { addToCart, linksFor, requestFor, triggerDownload } from "./dataAccessState";

export class MpDataMenu extends MpElement {
  static override properties = {
    ...MpElement.properties,
    inst: { attribute: false },
    cfg: { attribute: false },
    trigger: { attribute: false },
    notice: { state: true },
    hiddenWhileDrawing: { state: true },
  };
  declare inst: LayerInstance;
  declare cfg: LayerConfig;
  declare trigger: HTMLElement;
  declare notice: string;
  declare hiddenWhileDrawing: boolean;

  constructor() {
    super();
    this.notice = "";
    this.hiddenWhileDrawing = false;
  }

  private resized = new ResizeObserver(() => this.place());

  // The URLs follow the extent setting, which the embedded setting component edits.
  protected override follow() {
    return [this.ctx.downloads.subscribe(() => this.requestUpdate())];
  }

  override connectedCallback(): void {
    super.connectedCallback();
    document.addEventListener("keydown", this.onKey, true);
    document.addEventListener("pointerdown", this.onPointer, true);
    this.addEventListener("mp-draw-start", () => (this.hiddenWhileDrawing = true));
    this.addEventListener("mp-draw-end", () => {
      this.hiddenWhileDrawing = false;
      void this.updateComplete.then(() => this.focusFirst());
    });
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.resized.disconnect();
    document.removeEventListener("keydown", this.onKey, true);
    document.removeEventListener("pointerdown", this.onPointer, true);
  }

  /** Close and hand focus back to the button that opened the menu. */
  close(): void {
    const t = this.trigger;
    this.remove();
    if (t?.isConnected) t.focus();
  }

  focusFirst(): void {
    this.renderRoot.querySelector<HTMLElement>("input:checked, button")?.focus();
  }

  private onKey = (e: KeyboardEvent) => {
    if (e.key !== "Escape" || this.hiddenWhileDrawing || !this.ctx.scope.hears(e)) return;
    // The extent drawer owns Esc while drawing; otherwise Esc closes just this menu, not the drawer.
    e.stopPropagation();
    e.preventDefault();
    this.close();
  };

  private onPointer = (e: PointerEvent) => {
    if (this.hiddenWhileDrawing) return;
    const path = e.composedPath();
    if (path.includes(this) || path.includes(this.trigger)) return;
    this.remove(); // a click elsewhere: no focus steal
  };

  protected override firstUpdated(): void {
    // The extent setting inside renders after this menu does, which makes the menu taller.
    const box = this.renderRoot.querySelector(".menu");
    if (box) this.resized.observe(box);
  }

  protected override updated(): void {
    this.place();
  }

  /** Wide screens: under the button, kept inside the window. Phones use the CSS bottom sheet. */
  private place() {
    const box = this.renderRoot.querySelector<HTMLElement>(".menu");
    if (!box || !this.trigger?.isConnected) return;
    const r = this.trigger.getBoundingClientRect();
    const w = box.offsetWidth;
    const h = box.offsetHeight;
    const f = this.ctx.scope.frame();
    const left = Math.max(8, Math.min(r.left - f.left, f.width - w - 8));
    const below = r.bottom - f.top + 4;
    const top = below + h > f.height - 8 ? Math.max(8, r.top - f.top - h - 4) : below;
    this.style.setProperty("--x", `${left}px`);
    this.style.setProperty("--y", `${top}px`);
  }

  private copy = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      this.notice = "URL copied to the clipboard.";
    } catch {
      this.notice = "Could not copy. Select the URL below and copy it by hand.";
    }
  };

  override render() {
    const { cfg, inst } = this;
    const req = requestFor(this.ctx, inst);
    const links = linksFor(this.ctx, inst, cfg);
    const range = req.dateEnd ? `${req.date} to ${req.dateEnd}` : req.date;
    return html`<div
      class="menu glass"
      role="dialog"
      aria-label=${`Download ${cfg.title}`}
      ?hidden=${this.hiddenWhileDrawing}
    >
      <header>
        <h3>Download</h3>
        <button
          class="icon-btn"
          aria-label="Close download menu"
          title="Close (Esc)"
          @click=${() => this.close()}
        >
          ${icon("close")}
        </button>
      </header>
      <div class="scroll">
        <p class="what">${cfg.title}<br /><span class="muted">${range}</span></p>
        <mp-extent-setting .ctx=${this.ctx}></mp-extent-setting>
        ${
          links.length
            ? html`<ul class="methods">
                ${links.map(
                  (l) =>
                    html`<li>
                      <div class="m-title">${l.label}</div>
                      ${l.help ? html`<div class="muted m-help">${l.help}</div>` : nothing}
                      <code class="url" tabindex="0" aria-label=${`${l.label} URL`}>${l.url}</code>
                      <div class="row">
                        <button
                          class="btn primary"
                          data-act="download"
                          aria-label=${`Download ${l.label}`}
                          @click=${() => {
                            triggerDownload(l.url, l.filename);
                            this.notice = `Download started: ${l.filename}`;
                          }}
                        >
                          ${icon("download")} Download
                        </button>
                        <button
                          class="btn"
                          data-act="copy"
                          aria-label=${`Copy URL for ${l.label}`}
                          @click=${() => this.copy(l.url)}
                        >
                          ${icon("copy")} Copy URL
                        </button>
                        <button
                          class="btn"
                          data-act="cart"
                          aria-label=${`Add to cart: ${l.label}`}
                          @click=${() => (this.notice = addToCart(this.ctx, cfg, l))}
                        >
                          ${icon("cart")} Add to cart
                        </button>
                      </div>
                    </li>`,
                )}
              </ul>`
            : html`<p class="muted">No download is available for this product on this date.</p>`
        }
        <p class="notice muted" role="status">${this.notice || nothing}</p>
      </div>
    </div>`;
  }

  static override styles = [
    ...MpElement.styles,
    css`
      :host {
        position: fixed;
        inset: 0;
        z-index: 40;
        pointer-events: none;
      }
      [hidden] {
        display: none !important;
      }
      .menu {
        pointer-events: auto;
        position: fixed;
        /* Opens under its button but never past the drawer cap (app.json ui.maxPanelWidth). */
        --menu-w: min(380px, calc(100cqw - 16px), calc(var(--mp-panel-max) - 8px));
        inset-inline-start: min(var(--x, 8px), calc(var(--mp-panel-max) - var(--menu-w)));
        inset-block-start: var(--y, 8px);
        inline-size: var(--menu-w);
        max-block-size: calc(100cqh - 16px);
        display: flex;
        flex-direction: column;
        font-size: 13.5px;
      }
      .menu > header {
        flex: none;
        padding: 8px 9px 4px 17px;
      }
      .scroll {
        min-block-size: 0;
        overflow: auto;
        overscroll-behavior: contain;
        padding: 0 17px 17px;
        border-end-start-radius: var(--mp-r-card);
        border-end-end-radius: var(--mp-r-card);
        display: grid;
        gap: 8px;
        font-size: 13px;
      }
      header {
        display: flex;
        align-items: center;
        justify-content: space-between;
      }
      h3 {
        margin: 0;
        font-size: 15px;
      }
      .what {
        margin: 0;
      }
      .methods {
        list-style: none;
        margin: 0;
        padding: 0;
        display: grid;
        gap: 8px;
      }
      .methods li {
        border-radius: var(--mp-r-well);
        padding: 10px 12px 12px;
        border: 1px solid var(--mp-well-line);
        background: var(--mp-well);
        display: grid;
        gap: 6px;
      }
      .m-title {
        font-weight: 600;
      }
      .m-help {
        font-size: 12px;
      }
      .url {
        display: block;
        font: 11px/1.3 var(--mp-mono);
        max-block-size: calc(3lh + 8px); /* whole lines, with its padding and edges */
        overflow: auto;
        overflow-wrap: anywhere;
        padding: 4px 6px 2px; /* a fourth line would show in more */
        border-radius: 6px;
        border: 1px solid var(--mp-line);
      }
      .row {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
      }
      .notice {
        margin: 0;
        font-size: 12px;
      }
      .notice:empty {
        margin-block-start: -8px; /* no gap for what is not there */
      }
      @container (max-width: 720px) {
        .menu {
          inset-inline: var(--mp-inset);
          inset-block: auto calc(var(--mp-attr-h) + var(--mp-inset));
          inline-size: auto;
          max-block-size: 85cqh;
        }
      }
    `,
  ];
}

customElements.define("mp-data-menu", MpDataMenu);
