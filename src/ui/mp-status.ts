// Status messages, announced politely to screen readers. messages.ts has their order.
import { html, css } from "lit";
import { repeat } from "lit/directives/repeat.js";
import { MpElement } from "./base";
import type { StatusEntry } from "../services/status";
import { icon } from "./icons";
import { arrange, brief, type Hold, type Line } from "./messages";

export class MpStatus extends MpElement {
  static override properties = {
    ...MpElement.properties,
    said: { state: true },
    crowded: { type: Boolean },
  };
  declare said: StatusEntry[];
  /** The list scrolls (roomKeeper.ts says so). */
  declare crowded: boolean;
  /** The message under the pointer, and where it stands: the shell keeps it there. */
  under: { id: number; left: number; top: number } | null = null;
  private lines: Line[] = [];
  private hold: Hold | null = null;
  private off: (() => void) | null = null;
  private timers = new Map<number, number>();

  constructor() {
    super();
    this.said = [];
    this.crowded = false;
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
    this.said = l.filter((e) => !e.noData);
    this.toggleAttribute("quiet", !this.said.length);
    this.toggleAttribute("asks", !this.said.every(brief));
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
    this.under = null;
  }

  /** The number of the message that `el` is in, while it is said. */
  private idOf(el: EventTarget | null | undefined): number | null {
    const id = el instanceof Element ? Number(el.closest<HTMLElement>(".msg")?.dataset["id"]) : NaN;
    return this.said.some((e) => e.id === id) ? id : null;
  }

  protected override willUpdate(changed: Map<PropertyKey, unknown>): void {
    super.willUpdate(changed);
    if (this.under && !this.said.some((e) => e.id === this.under?.id)) this.under = null;
    const id = this.under?.id ?? this.idOf(this.renderRoot.querySelector(".msg:focus-within"));
    this.hold = id === null ? null : this.hold?.id === id ? this.hold : { id, lines: this.lines };
    // The shell says which end of the list stays where it is.
    const up = id !== null && getComputedStyle(this).getPropertyValue("--mp-grows").trim() === "up";
    this.lines = arrange(this.said, { crowded: this.crowded, up }, this.hold);
  }

  protected override updated(): void {
    this.askForRoom();
  }

  private readonly onPointer = (e: PointerEvent) => {
    const id = this.idOf(e.target);
    if (id === null || id === this.under?.id) return; // between two messages it is still on the last one
    this.under = { id, left: 0, top: 0 };
    this.stands();
    this.requestUpdate();
  };
  private readonly onPointerGone = () => {
    this.under = null;
    this.requestUpdate();
  };
  /** The message under the pointer belongs where it is now: it is new there, was scrolled, or could not stay. */
  readonly stands = (): void => {
    const box = this.boxOf(this.under?.id);
    if (this.under && box) this.under = { id: this.under.id, left: box.left, top: box.top };
  };
  /** Where a message is on the page now. */
  boxOf(id: number | undefined): DOMRect | null {
    return this.renderRoot.querySelector(`[data-id="${id}"]`)?.getBoundingClientRect() ?? null;
  }
  private readonly onFocus = (e: FocusEvent) => {
    // On its way to another message it is nowhere for a moment.
    if (e.type === "focusin" || this.idOf(e.relatedTarget) === null) this.requestUpdate();
  };

  override render() {
    return html`<div
      class="list"
      role="status"
      aria-live="polite"
      @pointerover=${this.onPointer}
      @pointerleave=${this.onPointerGone}
      @focusin=${this.onFocus}
      @focusout=${this.onFocus}
      @scroll=${this.stands}
    >
      ${repeat(
        this.lines,
        ({ e }) => e.id,
        ({ e, gone }) =>
          html`<div
            class=${`msg glass ${e.level} ${brief(e) ? "brief" : ""}`}
            data-id=${e.id}
            ?hidden=${gone}
          >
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
      .msg[hidden] {
        display: none;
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
