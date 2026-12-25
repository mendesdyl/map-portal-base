// Status messages, announced politely to screen readers.
import { html, css } from "lit";
import { MpElement } from "./base";
import type { StatusEntry } from "../services/status";
import { icon } from "./icons";

export class MpStatus extends MpElement {
  static override properties = { ...MpElement.properties, entries: { state: true } };
  declare entries: StatusEntry[];
  private off: (() => void) | null = null;
  private timers = new Map<number, number>();

  constructor() {
    super();
    this.entries = [];
  }

  protected override watches(): boolean {
    return false;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.off = this.ctx.status.subscribe((l) => this.show(l));
    this.show(this.ctx.status.list()); // what was said before this element was there
  }

  private show(l: StatusEntry[]): void {
    // "No data for this date" messages are shown by mp-nodata-notice, above the date bar.
    this.entries = l.filter((e) => !e.noData);
    // Info messages fade on their own; errors stay until dismissed.
    for (const e of l) {
      if (e.level === "info" && !e.action && !this.timers.has(e.id)) {
        this.timers.set(
          e.id,
          window.setTimeout(() => this.ctx.status.clear(e.id), 3000),
        );
      }
    }
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.off?.();
    this.timers.forEach((t) => clearTimeout(t));
    this.timers.clear();
  }

  override render() {
    return html`<div class="list" role="status" aria-live="polite">
      ${this.entries.map(
        (e) =>
          html`<div class=${`msg ${e.level}`}>
            ${e.level === "busy" ? html`<span class="spinner" aria-hidden="true"></span>` : ""}
            <span>${e.text}</span>
            ${
              e.action
                ? html`<button class="btn act" @click=${() => e.action?.run()}>${e.action.label}</button>`
                : ""
            }
            ${
              e.level === "error" || e.action
                ? html`<button
                    class="icon-btn"
                    aria-label="Dismiss"
                    @click=${() => this.ctx.status.clear(e.id)}
                  >
                    ${icon("close")}
                  </button>`
                : ""
            }
          </div>`,
      )}
    </div>`;
  }

  static override styles = [
    ...MpElement.styles,
    css`
      /* Centred in the free map area: the shell sets --mp-status-top and --mp-status-start (past the
         icon groups and the drawer when it is open); the end leaves room for the zoom buttons. */
      :host {
        position: absolute;
        inset-block-start: var(--mp-status-top, 8px);
        inset-inline: var(--mp-status-start, 0) 56px;
        display: flex;
        justify-content: center;
        pointer-events: none;
      }
      .list {
        display: grid;
        gap: 4px;
        max-inline-size: min(560px, 100%);
        pointer-events: auto;
      }
      .msg {
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 4px 12px;
        border-radius: 8px;
        background: var(--mp-surface);
        border: 1px solid var(--mp-border);
        box-shadow: var(--mp-shadow);
        font-size: 13px;
      }
      .act {
        padding-block: 2px;
        white-space: nowrap;
      }
      .msg.error {
        border-color: var(--mp-error);
        padding-inline-end: 4px;
      }
      .icon-btn {
        inline-size: 28px;
        block-size: 28px;
      }
      .spinner {
        inline-size: 12px;
        block-size: 12px;
        border: 2px solid var(--mp-fg-muted);
        border-block-start-color: transparent;
        border-radius: 50%;
        animation: spin 0.8s linear infinite;
      }
      @keyframes spin {
        to {
          transform: rotate(360deg);
        }
      }
      @media (prefers-reduced-motion: reduce) {
        .spinner {
          animation-duration: 3s;
        }
      }
    `,
  ];
}

customElements.define("mp-status", MpStatus);
