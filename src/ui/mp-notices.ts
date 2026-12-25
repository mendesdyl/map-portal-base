// Notices banner: active notices from notices.json, stacked at the top centre, clear of the panel
// buttons (top left) and the readout and zoom (top right). Dismissed ids live in localStorage.
// The first-visit tour prompt sits at the bottom of the same stack.
import { html, css } from "lit";
import { MpElement } from "./base";
import { icon } from "./icons";
import { activeNotices, safeLinks, type Notice } from "../core/notices";
import { dismissNotice, dismissedNotices, onNoticesChange } from "../services/noticeState";
import "./mp-tour-prompt";

const LABEL = { info: "Notice", warning: "Warning", critical: "Critical notice" } as const;

export class MpNotices extends MpElement {
  protected override watches(): boolean {
    return false;
  }

  private off: (() => void) | null = null;
  private timer = 0;

  override connectedCallback(): void {
    super.connectedCallback();
    this.off = onNoticesChange(() => this.requestUpdate());
    // A notice can start or end while the page is open.
    this.timer = window.setInterval(() => this.requestUpdate(), 60_000);
  }
  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.off?.();
    window.clearInterval(this.timer);
  }

  private item(n: Notice) {
    return html`<li class=${`notice ${n.severity}`}>
      <div class="body" role=${n.severity === "critical" ? "alert" : "status"}>
        <strong><span class="visually-hidden">${LABEL[n.severity]}: </span>${n.title}</strong>
        <span class="text">${n.text}</span>
        ${safeLinks(n.links).map((l) => html` <a href=${l.url} target="_blank" rel="noopener">${l.text}</a>`)}
      </div>
      ${
        n.dismissible
          ? html`<button
              class="icon-btn"
              aria-label=${`Dismiss notice: ${n.title}`}
              title="Dismiss"
              @click=${() => dismissNotice(n.id)}
            >
              ${icon("close")}
            </button>`
          : ""
      }
    </li>`;
  }

  override render() {
    const list = activeNotices(this.ctx.config.notices?.notices ?? [], new Date(), dismissedNotices());
    return html`<div class="stack">
      ${
        list.length
          ? html`<ul class="list" aria-label="Notices">
              ${list.map((n) => this.item(n))}
            </ul>`
          : ""
      }
      <mp-tour-prompt .ctx=${this.ctx}></mp-tour-prompt>
    </div>`;
  }

  static override styles = [
    ...MpElement.styles,
    css`
      :host {
        position: fixed;
        inset-block-start: 8px;
        /* Centred in the free strip between the open drawer (left) and the readout and zoom (right). */
        inset-inline: calc(var(--mp-drawer-x) + 328px) 240px;
        margin-inline: auto;
        inline-size: min(560px, 100%);
        z-index: 20;
        pointer-events: none;
      }
      .stack {
        display: flex;
        flex-direction: column;
        gap: 6px;
        max-block-size: 45vh;
        overflow: auto;
        pointer-events: none;
      }
      .stack > *,
      .notice {
        pointer-events: auto;
      }
      .list {
        list-style: none;
        margin: 0;
        padding: 0;
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
      .notice {
        display: flex;
        align-items: flex-start;
        gap: 8px;
        padding: 8px 6px 8px 12px;
        background: var(--mp-surface);
        border: 1px solid var(--mp-border);
        border-inline-start: 6px solid var(--mp-accent);
        border-radius: 12px;
        box-shadow: var(--mp-shadow);
        font-size: 13px;
      }
      .notice.warning {
        border-inline-start-color: var(--mp-warn);
      }
      .notice.critical {
        border-inline-start-color: var(--mp-error);
      }
      .body {
        flex: 1 1 auto;
        min-inline-size: 0;
        overflow-wrap: anywhere;
        padding-block: 4px;
      }
      a {
        color: var(--mp-accent);
      }
      @media (max-width: 640px) {
        /* Below the icon row, the readout and the scale line. */
        :host {
          inset-block-start: 116px;
          inset-inline: 8px;
          inline-size: auto;
          margin-inline: 0;
        }
        .stack {
          max-block-size: 40vh;
        }
      }
    `,
  ];
}

customElements.define("mp-notices", MpNotices);
