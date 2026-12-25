// Download cart: the URLs added from the layer tools, kept for the session (sessionStorage).
// Download all (one after another, 300 ms apart), copy the URL list, save a wget script, clear.
import { html, css, nothing } from "lit";
import { MpElement } from "../base";
import type { AppState } from "../../core/types";
import {
  DOWNLOAD_DELAY_MS,
  itemLabel,
  runSequential,
  scriptName,
  urlList,
  wgetScript,
  type CartItem,
} from "../../services/cart";
import { icon } from "../icons";
import "../tools/mp-extent-setting";
import { bindExtentOverlay, triggerDownload } from "../tools/dataAccessState";

export class MpCartPanel extends MpElement {
  static override properties = {
    ...MpElement.properties,
    items: { state: true },
    notice: { state: true },
    busy: { state: true },
  };
  declare items: readonly CartItem[];
  declare notice: string;
  declare busy: boolean;
  private abort = { aborted: false };

  constructor() {
    super();
    this.items = [];
    this.notice = "";
    this.busy = false;
  }

  protected override watches(n: AppState, p: AppState): boolean {
    return n.view !== p.view;
  }

  protected override follow() {
    bindExtentOverlay(this.ctx);
    this.items = this.ctx.cart.list();
    return [this.ctx.cart.subscribe((l) => (this.items = l))];
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.abort.aborted = true;
  }

  focusFirst(): void {
    this.renderRoot.querySelector<HTMLElement>("input:checked, button:not([disabled])")?.focus();
  }

  private async downloadAll() {
    const items = [...this.items];
    if (!items.length || this.busy) return;
    this.busy = true;
    const abort = (this.abort = { aborted: false });
    const { signal } = this.ctx.scope;
    const total = items.length;
    this.notice = `Starting ${total} download${total === 1 ? "" : "s"}. If only some start, allow pop-ups and multiple downloads for this site.`;
    const n = await runSequential(items, (i) => triggerDownload(i.url, i.filename), {
      delayMs: DOWNLOAD_DELAY_MS,
      signal: {
        get aborted() {
          return abort.aborted || signal.aborted;
        },
      },
      onProgress: (d) => (this.notice = `Started ${d} of ${total} downloads.`),
    });
    this.busy = false;
    if (n === total) this.notice = `Started ${total} download${total === 1 ? "" : "s"}.`;
  }

  private async copyList() {
    try {
      await navigator.clipboard.writeText(urlList(this.items));
      this.notice = `Copied ${this.items.length} URL${this.items.length === 1 ? "" : "s"} to the clipboard.`;
    } catch {
      this.notice = "Could not copy to the clipboard. Use Save wget script instead.";
    }
  }

  private saveWget() {
    const name = scriptName(this.ctx.config.app.shortTitle);
    const blob = new Blob([wgetScript(this.items, this.ctx.config.app.title)], {
      type: "text/x-shellscript;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.style.display = "none";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    this.notice = `Saved ${name}. Run it with: sh ${name}`;
  }

  private clear() {
    this.abort.aborted = true;
    this.ctx.cart.clear();
    this.notice = "Cart cleared.";
    this.focusFirst();
  }

  override render() {
    const n = this.items.length;
    return html`
      <div class="body">
        <mp-extent-setting .ctx=${this.ctx}></mp-extent-setting>
        <p class="muted hint">
          The extent applies to subsets added from the layer tools. Whole-file downloads ignore it.
        </p>
        <h3 id="cart-h">${n} item${n === 1 ? "" : "s"} in the cart</h3>
        ${
          n
            ? html`<ol aria-labelledby="cart-h">
                ${this.items.map(
                  (i) =>
                    html`<li>
                      <span class="lbl" title=${i.url}>${itemLabel(i)}</span>
                      <button
                        class="icon-btn"
                        aria-label=${`Remove ${itemLabel(i)} from the cart`}
                        @click=${() => {
                          this.ctx.cart.remove(i.url);
                          this.notice = "Removed from the cart.";
                        }}
                      >
                        ${icon("delete")}
                      </button>
                    </li>`,
                )}
              </ol>`
            : html`<p class="muted">
                Empty. Use the cart button on an active layer, or Add to cart in its download menu.
              </p>`
        }
        <div class="actions">
          <button
            class="btn primary"
            data-act="all"
            ?disabled=${!n || this.busy}
            @click=${() => this.downloadAll()}
          >
            ${icon("download")} Download all
          </button>
          <button class="btn" data-act="copy" ?disabled=${!n} @click=${() => this.copyList()}>
            ${icon("copy")} Copy URL list
          </button>
          <button class="btn" data-act="wget" ?disabled=${!n} @click=${() => this.saveWget()}>
            Save wget script
          </button>
          <button class="btn" data-act="clear" ?disabled=${!n} @click=${() => this.clear()}>
            ${icon("delete")} Clear
          </button>
        </div>
        <p class="notice muted" role="status">${this.notice || nothing}</p>
      </div>
    `;
  }

  static override styles = [
    ...MpElement.styles,
    css`
      :host {
        display: block;
      }
      .body {
        display: grid;
        gap: 10px;
        padding: 12px;
      }
      h3 {
        margin: 4px 0 0;
        font-size: 13px;
      }
      .hint {
        margin: 0;
        font-size: 12px;
      }
      ol {
        list-style: none;
        margin: 0;
        padding: 0;
        display: grid;
        gap: 4px;
      }
      li {
        display: flex;
        align-items: center;
        gap: 4px;
        padding: 2px 4px 2px 10px;
        border: 1px solid var(--mp-border);
        border-radius: 8px;
        background: var(--mp-surface-2);
        font-size: 13px;
      }
      .lbl {
        flex: 1;
        min-inline-size: 0;
        overflow-wrap: anywhere;
      }
      .actions {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
      }
      .btn {
        min-block-size: 36px;
      }
      .btn:disabled {
        opacity: 0.5;
        cursor: default;
      }
      .notice {
        margin: 0;
        min-block-size: 1.4em;
        font-size: 12px;
      }
    `,
  ];
}

customElements.define("mp-cart-panel", MpCartPanel);
