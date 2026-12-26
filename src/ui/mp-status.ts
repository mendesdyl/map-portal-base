// Status messages, announced politely to screen readers. messages.ts has their order.
//
// Where they do not all fit, a count says how many are out of view and leads to them. It stands between the buttons of
// a message, where that leaves room, or on a line of its own (attribute `row`, from roomKeeper.ts). Where neither goes
// without pushing a message out, the edge behind which they are is shaded.
import { html, css, nothing } from "lit";
import { repeat } from "lit/directives/repeat.js";
import { MpElement } from "./base";
import { isBrief as brief, type StatusEntry } from "../services/status";
import { icon } from "./icons";
import { arrange, outOfView, seenOf, type Hold, type Line } from "./messages";

/** About as wide as the count in its fewest words, in px, for before it has been drawn. */
const SHORT_COUNT = 60;

export class MpStatus extends MpElement {
  static override properties = {
    ...MpElement.properties,
    said: { state: true },
    crowded: { type: Boolean },
    more: { state: true },
  };
  declare said: StatusEntry[];
  /** The list scrolls (roomKeeper.ts says so). */
  declare crowded: boolean;
  /** How many messages are out of view. */
  declare more: number;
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
    this.more = 0;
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
    // What only says something in passing fades on its own; the rest stays until dismissed.
    for (const e of l) {
      if (e.level === "info" && brief(e) && !this.timers.has(e.id)) {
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

  protected override updated(changed: Map<PropertyKey, unknown>): void {
    // Another count while the list scrolls takes no other room, and looking for some would stop the scrolling.
    if (changed.size === 1 && changed.get("more")) this.count();
    else this.askForRoom();
  }

  private readonly onPointer = (e: PointerEvent) => {
    const id = this.idOf(e.target);
    if (id === null || id === this.under?.id) return; // between two messages it is still on the last one
    this.under = { id, left: 0, top: 0 };
    this.stands();
    this.requestUpdate();
  };
  private readonly onPointerGone = (e: PointerEvent) => {
    this.under = null;
    this.requestUpdate();
    // What came meanwhile may be out of view: failures are at the start again. A finger also leaves when it starts to
    // scroll, and somebody with the keyboard keeps what they are on in view.
    if (e.pointerType !== "mouse" || this.renderRoot.querySelector(".msg :focus-visible")) return;
    void this.updateComplete.then(() => this.list()?.scrollTo({ top: 0, behavior: "instant" }));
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
  list(): HTMLElement | null {
    return this.renderRoot.querySelector<HTMLElement>(".list");
  }

  /** The messages that are shown, from top to bottom, and what can be seen of their list. */
  private spans() {
    const { top, bottom } = this.list()?.getBoundingClientRect() ?? { top: 0, bottom: 0 };
    const all = [...this.renderRoot.querySelectorAll<HTMLElement>(".msg")]
      .map((el) => ({ el, top: el.getBoundingClientRect().top, bottom: el.getBoundingClientRect().bottom }))
      .filter((m) => m.bottom > m.top);
    return { all, view: { top, bottom } };
  }
  /** How much is seen of each message, in px. */
  seen(): Map<HTMLElement, number> {
    const { all, view } = this.spans();
    return new Map(all.map((m) => [m.el, seenOf(m, view)]));
  }

  /**
   * A place for the count between the buttons of a message that is seen: from the corner of the list, in px. If all of
   * its words do not fit there, it shows fewer.
   */
  private spot(): { left: number; top: number } | null {
    const note = this.renderRoot.querySelector<HTMLElement>(".more");
    for (const short of [false, true]) {
      note?.toggleAttribute("short", short);
      const button = note?.querySelector("button");
      const at = this.between(button?.offsetWidth ?? SHORT_COUNT, button?.offsetHeight ?? 24);
      if (at) return at;
    }
    note?.removeAttribute("short");
    return null;
  }
  private between(width: number, height: number): { left: number; top: number } | null {
    const list = this.list()?.getBoundingClientRect();
    const { all, view } = this.spans();
    const { hidden } = outOfView(all, view);
    for (const m of all) {
      const row = m.el.querySelector(".acts")?.getBoundingClientRect();
      const cross = m.el.querySelector(".acts .icon-btn")?.getBoundingClientRect();
      if (!list || !row || !cross || hidden.includes(m)) continue;
      const from = m.el.querySelector(".act")?.getBoundingClientRect().right ?? row.left;
      const middle = (cross.top + cross.bottom - height) / 2;
      const top = Math.min(Math.max(middle, view.top), view.bottom - height);
      // 4px is the gap to the text above the buttons.
      if (cross.left - from < width + 12 || top < row.top - 4 || top + height > row.bottom + 4) continue;
      return { left: cross.left - 6 - width - list.left, top: top - list.top };
    }
    return null;
  }

  /** Some are out of view, and there is no place for a count of them. */
  get needsRow(): boolean {
    const { all, view } = this.spans();
    return outOfView(all, view).hidden.length > 0 && !this.spot();
  }

  /** Says how many are out of view. Nothing moves by it. */
  count(): void {
    const { all, view } = this.spans();
    const { hidden } = outOfView(all, view);
    this.more = hidden.length;
    const note = this.renderRoot.querySelector<HTMLElement>(".more");
    const row = this.hasAttribute("row");
    if (row) note?.removeAttribute("short");
    const at = hidden.length && !row ? this.spot() : null;
    note?.style.setProperty("left", at ? `${at.left}px` : "");
    note?.style.setProperty("top", at ? `${at.top}px` : "");
    this.dataset["sign"] = !hidden.length ? "" : row || at ? "count" : "edge";
    this.toggleAttribute(
      "above",
      hidden.some((m) => m.top < view.top),
    );
    this.toggleAttribute(
      "below",
      hidden.some((m) => m.bottom > view.bottom),
    );
  }

  private readonly onScroll = () => {
    this.stands();
    this.count();
  };
  private readonly onMore = async () => {
    const { all, view } = this.spans();
    const next = outOfView(all, view).next?.el;
    this.under = null; // it may move now
    this.requestUpdate();
    await this.updateComplete;
    const list = this.list();
    if (!next || !list) return;
    list.scrollTop += next.getBoundingClientRect().top - list.getBoundingClientRect().top;
    this.count();
    // The count goes: nothing is out of view any more, or it has no place here. The focus goes on to what it led to.
    if (this.dataset["sign"] !== "count") next.querySelector("button")?.focus({ preventScroll: true });
  };
  private readonly onFocus = (e: FocusEvent) => {
    // On its way to another message it is nowhere for a moment.
    if (e.type === "focusin" || this.idOf(e.relatedTarget) === null) this.requestUpdate();
  };

  override render() {
    return html`<div class="box" @pointerover=${this.onPointer} @pointerleave=${this.onPointerGone}>
      <div
        class="list"
        role="status"
        aria-live="polite"
        @focusin=${this.onFocus}
        @focusout=${this.onFocus}
        @scroll=${this.onScroll}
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
                !brief(e)
                  ? html`<span class="acts">
                      ${
                        e.action
                          ? html`<button class="btn act" @click=${() => e.action?.run()}>
                              ${e.action.label}
                            </button>`
                          : ""
                      }
                      <button
                        class="icon-btn"
                        aria-label="Dismiss"
                        @click=${() => this.ctx.status.clear(e.id)}
                      >
                        ${icon("close")}
                      </button>
                    </span>`
                  : ""
              }
            </div>`,
        )}
      </div>
      <div class="more veil" role="status">
        ${
          this.more
            ? html`<button @click=${this.onMore}>
                ${this.more} more<span class="word"> message${this.more > 1 ? "s" : ""}</span>
              </button>`
            : nothing
        }
      </div>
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
      .box {
        --line: 24px; /* of the count */
        display: grid;
        min-inline-size: 0;
        max-inline-size: min(560px, 100%);
        position: relative;
        pointer-events: auto;
      }
      .list {
        display: grid;
        gap: 6px;
        justify-items: center;
        min-inline-size: 0;
        scrollbar-width: thin;
        scrollbar-color: var(--mp-fg-muted) transparent;
      }
      /* Between the buttons of a message, which is its surface; or on its own line, with one of its own. */
      .more {
        position: absolute;
        z-index: 1;
        inline-size: max-content;
        border-radius: var(--mp-r-round);
      }
      .more button {
        block-size: var(--line);
        padding-inline: 10px;
        border: 1px solid var(--mp-line);
        border-radius: inherit;
        font-size: 12px;
        font-weight: 600;
        white-space: nowrap;
      }
      .more[short] .word {
        position: absolute;
        clip-path: inset(50%); /* still read out, and still in its name */
      }
      .more button:hover {
        border-color: var(--mp-field-line);
      }
      :host([row]) .box {
        padding-block-end: calc(var(--line) + 6px);
      }
      :host([row]) .more {
        inset-block-end: 0;
        inset-inline: 0;
        margin-inline: auto;
      }
      :host(:not([row])) .more::before {
        display: none;
      }
      :host(:not([data-sign="count"])) .more {
        visibility: hidden;
      }
      /* No place for a count: a shade on the side where there are more. What is under it, a message or the map between
         two, may be as dark as the shade, so it brings its own strip to lie on. */
      .box::before,
      .box::after {
        --shade: color-mix(in srgb, var(--mp-fg) 70%, transparent), transparent;
        position: absolute;
        z-index: 1;
        inset-inline: 15%;
        block-size: 11px;
        border-radius: var(--mp-r-round);
        pointer-events: none;
      }
      .box::before {
        inset-block-start: 0;
        background: radial-gradient(farthest-side at 50% 0, var(--shade)) var(--mp-veil);
      }
      .box::after {
        inset-block-end: 0;
        background: radial-gradient(farthest-side at 50% 100%, var(--shade)) var(--mp-veil);
      }
      :host([data-sign="edge"][above]) .box::before,
      :host([data-sign="edge"][below]) .box::after {
        content: "";
      }
      /* The system leaves out what is shaded: a line then. */
      @media (forced-colors: active) {
        .box::before,
        .box::after {
          block-size: 6px;
          border: 1px solid Canvas;
          background: CanvasText;
          forced-color-adjust: none;
        }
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
        .box {
          --line: var(--mp-attr-line);
        }
        .icon-btn {
          inline-size: 44px;
          block-size: 44px;
        }
      }
    `,
  ];
}

customElements.define("mp-status", MpStatus);
