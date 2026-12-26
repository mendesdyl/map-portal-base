// Status messages, announced politely to screen readers.
import { html, css } from "lit";
import { MpElement } from "./base";
import type { StatusEntry } from "../services/status";
import { icon } from "./icons";

/** Says something and goes away by itself. */
const brief = (e: StatusEntry) => e.level !== "error" && !e.action;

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
    // Failures first, then what asks for something, then "Loading …": where there is little room, what is last goes.
    const said = l.filter((e) => !e.noData);
    this.entries = [
      ...said.filter((e) => e.level === "error"),
      ...said.filter((e) => e.level !== "error" && e.action),
      ...said.filter((e) => brief(e)),
    ];
    this.toggleAttribute("quiet", !this.entries.length);
    this.toggleAttribute("asks", !this.entries.every(brief));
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

  protected override updated(): void {
    this.askForRoom();
  }

  override render() {
    return html`<div class="list" role="status" aria-live="polite">
      ${this.entries.map(
        (e) =>
          html`<div class=${`msg glass ${e.level} ${brief(e) ? "brief" : ""}`}>
            ${e.level === "busy" ? html`<span class="spinner" aria-hidden="true"></span>` : ""}
            <span>${e.text}</span>
            ${
              e.level === "error" || e.action
                ? html`<span class="acts">
                    ${
                      e.action
                        ? html`<button class="btn act" @click=${() => e.action?.run()}>
                            ${e.action.label}
                          </button>`
                        : ""
                    }
                    <button class="icon-btn" aria-label="Dismiss" @click=${() => this.ctx.status.clear(e.id)}>
                      ${icon("close")}
                    </button>
                  </span>`
                : ""
            }
          </div>`,
      )}
    </div>`;
  }

  static override styles = [
    ...MpElement.styles,
    css`
      /* Centred in the cell that the shell gives it. */
      :host {
        display: flex;
        justify-content: center;
        min-inline-size: 0;
      }
      .list {
        display: grid;
        gap: 6px;
        justify-items: center;
        max-inline-size: min(560px, 100%);
        scrollbar-width: thin;
        scrollbar-color: var(--mp-fg-muted) transparent;
        pointer-events: auto;
      }
      .msg {
        display: flex;
        align-items: center;
        gap: 9px;
        padding: 8px 16px;
        font-size: 13.5px;
        overflow-wrap: anywhere;
      }
      .acts {
        flex: 1 0 auto;
        display: flex;
        align-items: center;
        gap: 9px;
      }
      .acts .icon-btn {
        margin-inline-start: auto;
      }
      .act {
        padding-block: 2px;
        white-space: nowrap;
      }
      .msg:has(.icon-btn) {
        padding-inline-end: 7px;
      }
      /* With a button: all on one line, or the text above and the buttons below it. */
      .msg:has(.act) {
        flex-wrap: wrap;
        row-gap: 4px;
      }
      .msg.error::before {
        border: max(1px, var(--mp-edge-w)) solid var(--mp-error);
      }
      /* However many there are, half of the portal stays free. */
      .list:has(.msg:nth-child(4)) {
        max-block-size: 50cqh;
        overflow: auto;
      }
      @container (max-height: 420px) {
        .list:has(.msg:nth-child(2)) {
          max-block-size: max(50cqh, 150px);
          overflow: auto;
        }
      }
      /* The shell has no room for them (roomKeeper.ts). */
      :host([terse]) .brief {
        display: none;
      }
      /* Too much even so: the messages scroll. */
      :host([squeezed]) .list {
        max-block-size: var(--mp-said-max);
        overflow: auto;
      }
      .icon-btn {
        inline-size: 32px;
        block-size: 32px;
      }
      .spinner {
        inline-size: 12px;
        block-size: 12px;
        border: 2px solid var(--mp-fg-muted);
        border-block-start-color: transparent;
        border-radius: 50%;
        animation: spin calc(0.8s * var(--mp-motion)) linear infinite;
      }
      @keyframes spin {
        to {
          transform: rotate(360deg);
        }
      }
      @media (pointer: coarse) {
        .icon-btn {
          inline-size: 44px;
          block-size: 44px;
        }
      }
    `,
  ];
}

customElements.define("mp-status", MpStatus);
