// Popup for a click on one of the user's own features: every field (http/https values are links) and,
// for something the user drew, a button to remove it. Esc or the close button closes it.
// On phones it is a bottom sheet. The point-value popup stays closed for these clicks (see map/pointQuery.ts).
import { css, html, nothing } from "lit";
import { MpElement } from "../base";
import type { LonLat } from "../../core/types";
import { pointQuery, type PointQuery } from "../../map/pointQuery";
import { userDataTools, type UserHit } from "../../map/userData";
import { displayValue, linkHref } from "../../services/userData";
import { icon } from "../icons";

/** Fields a drawn item carries for styling; not interesting to read. */
const DRAWN_HIDDEN: ReadonlySet<string> = new Set(["kind", "icon", "size", "color"]);

export class MpUserDataPopup extends MpElement {
  static override properties = { ...MpElement.properties, hits: { state: true } };
  declare hits: UserHit[];
  constructor() {
    super();
    this.hits = [];
  }
  protected override watches(): boolean {
    return false;
  }
  private off: (() => void) | null = null;
  private q: PointQuery | null = null;
  private onMove = () => this.place();

  protected override updated(): void {
    if (this.ctx && !this.off) {
      const tools = userDataTools(this.ctx.map);
      if (!tools) return;
      this.q = pointQuery(this.ctx.map);
      this.off = tools.onClick((h) => void this.show(h));
      this.ctx.map.map.on("postrender", this.onMove);
    }
    this.place();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.off?.();
    this.off = null;
    this.ctx?.map.map.un("postrender", this.onMove);
    document.removeEventListener("keydown", this.onKey, true);
  }

  private onKey = (e: KeyboardEvent) => {
    if (e.key !== "Escape" || !this.hits.length || !this.ctx.scope.hears(e)) return;
    e.stopPropagation();
    e.preventDefault();
    this.close(true);
  };

  close(refocus: boolean): void {
    this.hits = [];
    document.removeEventListener("keydown", this.onKey, true);
    if (refocus) this.ctx.map.map.getTargetElement()?.focus();
  }

  private async show(hits: UserHit[]): Promise<void> {
    if (!hits.length) {
      if (this.hits.length) this.close(false);
      return;
    }
    this.hits = hits;
    document.addEventListener("keydown", this.onKey, true);
    await this.updateComplete;
    this.renderRoot.querySelector<HTMLElement>(".popup")?.focus();
  }

  private get anchor(): LonLat | null {
    return this.hits[0]?.lonLat ?? null;
  }

  private place(): void {
    const box = this.renderRoot.querySelector<HTMLElement>(".popup");
    const at = this.anchor;
    if (!box || !at) return;
    const px = this.q?.screenPoint(at);
    if (!px) return;
    const f = this.ctx.scope.frame();
    const x = Math.max(8, Math.min(px[0] - f.left + 14, f.width - box.offsetWidth - 8));
    const y = Math.max(8, Math.min(px[1] - f.top - box.offsetHeight / 2, f.height - box.offsetHeight - 8));
    this.style.setProperty("--x", `${x}px`);
    this.style.setProperty("--y", `${y}px`);
  }

  private value(v: unknown) {
    const href = linkHref(v);
    return href
      ? html`<a href=${href} target="_blank" rel="noopener noreferrer">${displayValue(v)}</a>`
      : displayValue(v);
  }

  private removeItem(h: UserHit) {
    if (h.featureId === undefined) return;
    userDataTools(this.ctx.map)?.data.removeFeature(String(h.featureId));
    this.close(true);
  }

  override render() {
    if (!this.hits.length) return nothing;
    return html`<div class="popup glass" role="dialog" aria-labelledby="ud-title" tabindex="-1">
      <header>
        <h3 id="ud-title">My data</h3>
        <button
          class="icon-btn"
          aria-label="Close my data details"
          title="Close (Esc)"
          @click=${() => this.close(true)}
        >
          ${icon("close")}
        </button>
      </header>
      <div class="scroll">
        ${this.hits.map((h) => {
          const rows = Object.entries(h.properties).filter(([k]) => !(h.drawn && DRAWN_HIDDEN.has(k)));
          return html`<section data-layer=${h.layerId}>
            <h4>${h.layerTitle}</h4>
            ${
              rows.length
                ? html`<dl>
                    ${rows.map(
                      ([k, v]) =>
                        html`<dt>${k}</dt>
                          <dd>${this.value(v)}</dd>`,
                    )}
                  </dl>`
                : html`<p class="muted">No fields.</p>`
            }
            ${
              h.drawn && h.featureId !== undefined
                ? html`<button class="btn" @click=${() => this.removeItem(h)}>
                    ${icon("delete")} Remove this item
                  </button>`
                : nothing
            }
          </section>`;
        })}
      </div>
    </div>`;
  }

  static override styles = [
    ...MpElement.styles,
    css`
      :host {
        position: fixed;
        inset: 0;
        z-index: 30;
        pointer-events: none;
      }
      .popup {
        pointer-events: auto;
        position: fixed;
        inset-inline-start: var(--x, 8px);
        inset-block-start: var(--y, 8px);
        inline-size: min(340px, calc(100cqw - 16px));
        max-block-size: calc(100cqh - 16px);
        display: flex;
        flex-direction: column;
        font-size: 13.5px;
      }
      .popup > header {
        flex: none;
        padding: 8px 9px 4px 17px;
      }
      .scroll {
        min-block-size: 0;
        overflow: auto;
        overscroll-behavior: contain;
        padding: 0 17px 14px;
        border-end-start-radius: var(--mp-r-card);
        border-end-end-radius: var(--mp-r-card);
      }
      header {
        display: flex;
        align-items: center;
        justify-content: space-between;
      }
      h3,
      h4 {
        margin: 0;
        font-size: 14px;
      }
      h4 {
        padding-block: 6px 2px;
        border-block-start: 1px solid var(--mp-line);
      }
      dl {
        display: grid;
        grid-template-columns: minmax(0, max-content) minmax(0, 1fr);
        gap: 2px 10px;
        margin: 4px 0 8px;
      }
      dt {
        color: var(--mp-fg-muted);
        overflow-wrap: anywhere;
      }
      dd {
        margin: 0;
        overflow-wrap: anywhere;
      }
      a {
        color: var(--mp-accent-ink);
        text-decoration: underline;
      }
      /* A sheet at the bottom, clear of the credits. */
      @container (max-width: 720px) {
        .popup {
          inset-inline: var(--mp-inset);
          inset-block: auto calc(var(--mp-attr-h) + var(--mp-inset));
          inline-size: auto;
          max-block-size: 60cqh;
        }
      }
    `,
  ];
}

customElements.define("mp-userdata-popup", MpUserDataPopup);
