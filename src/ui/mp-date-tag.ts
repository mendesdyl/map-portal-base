// The date pill of a layer: "1993-01-04 to 2026-09-06". It shows only when it has something to say
// (core/coverage.ts showsDates): the selected day has no data, or nothing new is coming in. Pointing at it,
// focusing it or pressing it opens a small panel that says why, which services have which dates, and how to
// reach the data provider.
//
// The panel holds a link, so it is not a plain tooltip: it stays open while the pointer or the focus is in it,
// follows the pill in the tab order, and Esc closes it. The Popover API puts it above the drawer, which clips.
import { css, html, nothing, type PropertyValues } from "lit";
import { showsDates } from "../core/coverage";
import type { AppState, IsoDate, LayerConfig } from "../core/types";
import { finding, serviceLines, tagText } from "../services/coverageText";
import { MpElement } from "./base";
import { contactLink } from "./contactLink";
import { dateTagStyles } from "./dateTag";
import { icon } from "./icons";
import { openInfo } from "./tools/infoDialog";

const OPEN_MS = 300;
const CLOSE_MS = 250;
const GAP = 4;
const EDGE = 8;

export class MpDateTag extends MpElement {
  static override properties = {
    ...MpElement.properties,
    layer: { attribute: false },
    date: { attribute: false },
    fallbackText: { attribute: false },
    open: { state: true },
  };
  declare layer: LayerConfig;
  /** The day of a date-pinned layer; absent = the selected day. */
  declare date: IsoDate | undefined;
  /** What to show when the dates have nothing to say, e.g. "Latest: 12 Dec 2026". */
  declare fallbackText: string | undefined;
  declare open: boolean;
  /** Pressed open: stays until pressed again, left with the keyboard, or pressed elsewhere. */
  private pinned = false;
  private timer = 0;

  constructor() {
    super();
    this.open = false;
  }

  protected override watches(n: AppState, p: AppState): boolean {
    return n.date !== p.date;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.addEventListener("focusout", this.onFocusOut);
    this.addEventListener("keydown", this.onKey);
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.close();
  }

  private show(): void {
    window.clearTimeout(this.timer);
    if (this.open) return;
    this.open = true;
    document.addEventListener("pointerdown", this.onOutside, true);
    window.addEventListener("scroll", this.onScroll, true);
  }

  private close = (): void => {
    window.clearTimeout(this.timer);
    this.open = this.pinned = false;
    document.removeEventListener("pointerdown", this.onOutside, true);
    window.removeEventListener("scroll", this.onScroll, true);
  };

  private soon(fn: () => void, ms: number): void {
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(fn, ms);
  }

  private onEnter = (e: PointerEvent) => {
    if (e.pointerType !== "touch") this.soon(() => this.show(), this.open ? 0 : OPEN_MS);
  };
  private onLeave = (e: PointerEvent) => {
    if (e.pointerType !== "touch" && !this.pinned) this.soon(this.close, CLOSE_MS);
  };
  private onPress = () => {
    if (this.open && this.pinned) return this.close();
    this.show();
    this.pinned = true;
  };
  private onFocus = (e: FocusEvent) => {
    if ((e.target as HTMLElement).matches(":focus-visible")) this.show();
  };
  private onFocusOut = (e: FocusEvent) => {
    const to = e.relatedTarget;
    if (!(to instanceof Node) || !this.renderRoot.contains(to)) this.close();
  };
  private onKey = (e: KeyboardEvent) => {
    if (e.key !== "Escape" || !this.open) return;
    // Esc closes this panel only, not the drawer around it.
    e.stopPropagation();
    this.renderRoot.querySelector<HTMLElement>("button.date-tag")?.focus();
    this.close();
  };
  private onOutside = (e: PointerEvent) => {
    if (!e.composedPath().includes(this)) this.close();
  };
  private onScroll = (e: Event) => {
    if (!e.composedPath().includes(this)) this.close();
  };

  protected override updated(changed: PropertyValues): void {
    super.updated(changed);
    if (!changed.has("open") || !this.open) return;
    const tip = this.renderRoot.querySelector<HTMLElement>(".tip");
    const tag = this.renderRoot.querySelector<HTMLElement>("button.date-tag");
    if (!tip || !tag) return;
    tip.showPopover?.(); // in the top layer, so it is placed in the window and not in the portal
    const r = tag.getBoundingClientRect();
    const { clientWidth: vw, clientHeight: vh } = document.documentElement;
    const below = r.bottom + GAP + tip.offsetHeight <= vh - EDGE;
    const top = below ? r.bottom + GAP : Math.max(EDGE, r.top - GAP - tip.offsetHeight);
    tip.style.top = `${Math.round(top)}px`;
    tip.style.left = `${Math.round(Math.max(EDGE, Math.min(r.left, vw - tip.offsetWidth - EDGE)))}px`;
  }

  override render() {
    const { ctx, layer: cfg } = this;
    const date = this.date ?? this.state.date;
    const c = ctx.coverage.of(cfg, date);
    if (!showsDates(c))
      return this.fallbackText ? html`<span class="date-tag">${this.fallbackText}</span>` : nothing;
    const tag = tagText(cfg, c);
    return html`<button
        type="button"
        class="date-tag"
        aria-label=${tag.label}
        aria-expanded=${this.open}
        aria-describedby=${this.open ? "why" : nothing}
        @pointerenter=${this.onEnter}
        @pointerleave=${this.onLeave}
        @focus=${this.onFocus}
        @click=${this.onPress}
      >
        ${tag.text}</button
      >${this.open ? this.renderTip(cfg, date) : nothing}`;
  }

  private renderTip(cfg: LayerConfig, date: IsoDate) {
    const { ctx } = this;
    const c = ctx.coverage.of(cfg, date);
    const lines = serviceLines(ctx.config, cfg, c, date).filter((l) => !l.down);
    return html`<div
      class="tip"
      popover="manual"
      role="group"
      aria-label=${`Dates of ${cfg.title}`}
      @pointerenter=${this.onEnter}
      @pointerleave=${this.onLeave}
    >
      <p id="why">${finding(ctx.config, cfg, c, date)}</p>
      ${
        lines.length
          ? html`<ul>
              ${lines.map((l) => html`<li><b>${l.name}</b>: ${l.dates}</li>`)}
            </ul>`
          : nothing
      }
      <p>
        <button
          type="button"
          class="link"
          @click=${() => {
            this.close();
            openInfo(ctx, cfg, undefined, { explain: true });
          }}
        >
          ${icon("info")}<span
            >${c.none ? "Why there is no data" : "More about these services and dates"}</span
          >
        </button>
      </p>
      ${contactLink(ctx, cfg, date)}
    </div>`;
  }

  static override styles = [
    ...MpElement.styles,
    dateTagStyles,
    css`
      :host {
        display: contents;
      }
      .date-tag {
        margin-block-end: 4px;
      }
      button.date-tag {
        border: 0;
        font-family: inherit;
        cursor: help;
        text-align: start;
      }
      button.date-tag:hover {
        text-decoration: underline dotted;
        text-underline-offset: 2px;
      }
      button:focus-visible,
      a:focus-visible {
        outline-offset: 1px;
      }
      .tip {
        position: fixed;
        inset: auto;
        margin: 0;
        box-sizing: border-box;
        inline-size: max-content;
        /* In the top layer, so this belongs to the window and not to the portal. It has links, so it keeps the
           theme's colours. */
        max-inline-size: min(340px, calc(100vw - 16px));
        padding: 10px 14px;
        border-color: var(--mp-field-line);
        border-radius: var(--mp-r-field);
        background: var(--mp-tint);
        color: var(--mp-fg);
        font-size: 12.5px;
        line-height: 1.4;
        z-index: 5;
      }
      .tip p {
        margin: 0;
      }
      .tip p + p,
      .tip ul + p {
        margin-block-start: 6px;
      }
      .tip ul {
        margin: 6px 0 0;
        padding-inline-start: 16px;
      }
      .link {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        padding: 0;
        border: 0;
        background: none;
        font: inherit;
        text-align: start;
        text-decoration: underline;
        cursor: pointer;
      }
      .link,
      .tip a {
        color: var(--mp-accent-ink);
      }
      .link svg.icon {
        inline-size: 14px;
        block-size: 14px;
      }
      @media (pointer: coarse) {
        button.date-tag {
          padding-block: 5px;
        }
        .tip p {
          padding-block: 4px;
        }
      }
    `,
  ];
}

customElements.define("mp-date-tag", MpDateTag);
