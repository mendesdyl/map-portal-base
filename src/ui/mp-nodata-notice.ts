// "This layer has no data for this date": one notice per layer instance, just above the date bar, with a
// button that jumps to the layer's last day of data. It appears with a Dock-style bounce (two or three
// hops of decreasing height, then rest); with prefers-reduced-motion it only fades in. The model (which
// status messages count, where the jump goes) is pure and lives in services/noData.ts.
import { html, css, nothing } from "lit";
import { repeat } from "lit/directives/repeat.js";
import { MpElement } from "./base";
import { setWhen } from "../core/actions";
import { windowAt } from "../core/steps";
import type { AppState } from "../core/types";
import type { StatusEntry } from "../services/status";
import { anchorOffset, jumpName, noDataNotices, type NoDataNotice } from "../services/noData";
import { icon } from "./icons";
import { openInfo } from "./tools/infoDialog";

export class MpNodataNotice extends MpElement {
  static override properties = { ...MpElement.properties, entries: { state: true } };
  declare entries: StatusEntry[];
  private off: (() => void) | null = null;
  private ro: ResizeObserver | null = null;
  private watched: Element[] = [];

  constructor() {
    super();
    this.entries = [];
  }

  // Notices depend on the layers and the latest dates, not on every state change.
  protected override watches(next: AppState, prev: AppState): boolean {
    return next.layers !== prev.layers;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    window.addEventListener("resize", this.place);
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.off?.();
    this.off = null;
    this.ro?.disconnect();
    this.ro = null;
    window.removeEventListener("resize", this.place);
  }

  protected override firstUpdated(): void {
    this.entries = this.ctx.status.list().filter((e) => e.noData);
    this.off = this.ctx.status.subscribe((l) => {
      this.entries = l.filter((e) => e.noData);
    });
    // The notices sit on the date bar's top edge wherever the bar is: open, retracted to its pill,
    // wrapped on a phone, or moved by the legend. Watch the bar, its row and the window.
    const root = this.getRootNode() as ParentNode;
    const bar = root.querySelector("mp-datebar");
    this.watched = [bar, bar?.parentElement].filter((e): e is Element => Boolean(e));
    this.ro = new ResizeObserver(this.place);
    this.watched.forEach((e) => this.ro?.observe(e));
    this.place();
  }

  /** Put the notices' bottom edge on the date bar's top edge (a CSS variable; the gap is in CSS). */
  private place = (): void => {
    const bar = this.watched[0];
    const r = bar?.getBoundingClientRect();
    const f = this.ctx.scope.frame();
    const off = anchorOffset(f.height, r ? { top: r.top - f.top, height: r.height } : null);
    if (off === null) this.style.removeProperty("--mp-nd-anchor");
    else this.style.setProperty("--mp-nd-anchor", `${off}px`);
  };

  protected override updated(): void {
    this.place();
  }

  private jump(n: NoDataNotice): void {
    const j = n.jump;
    if (!j) return;
    this.ctx.store.update((s) => setWhen(s, windowAt(s, this.ctx.config, j.end)));
    this.ctx.status.clear(n.statusId);
  }

  private notices(): NoDataNotice[] {
    const { config, latest, coverage, active } = this.ctx;
    return noDataNotices(this.entries, this.state, config, latest, coverage, active);
  }

  override render() {
    const list = this.notices();
    // Bounce on first appearance only: the element is kept by its layer uid across re-renders.
    // The live region exists only while there is something to say (an always-present empty one would
    // be a second `status` landmark beside mp-status).
    if (!list.length) return nothing;
    return html`<div class="list" role="status" aria-live="polite">
      ${repeat(
        list,
        (n) => n.key,
        (n) =>
          html`<div class="notice" data-layer=${n.key}>
            <span class="text">${n.text}</span>
            ${
              n.jump
                ? html`<button class="btn jump" aria-label=${jumpName(n)} @click=${() => this.jump(n)}>
                    Jump to ${n.jump.label}
                  </button>`
                : nothing
            }
            ${
              n.explain
                ? html`<button
                    class="btn why"
                    aria-label=${`See why ${n.title} has no data`}
                    @click=${() => n.explain && openInfo(this.ctx, n.explain, undefined, { explain: true })}
                  >
                    See why
                  </button>`
                : nothing
            }
            <button
              class="icon-btn dismiss"
              aria-label=${`Dismiss: ${n.title} has no data`}
              title="Dismiss"
              @click=${() => this.ctx.status.clear(n.statusId)}
            >
              ${icon("close")}
            </button>
          </div>`,
      )}
    </div>`;
  }

  static override styles = [
    ...MpElement.styles,
    css`
      /* Centred over the date bar's row (the bar is centred in it), bottom edge a gap above the bar's top
         edge; the shell lays the host out and --mp-nd-anchor is measured from the bar. */
      :host {
        position: absolute;
        inset-inline: calc(var(--mp-bl-x) + var(--mp-bl-w) + 8px) 0;
        inset-block-end: calc(var(--mp-nd-anchor, var(--mp-attr-h)) + var(--mp-nd-gap, 8px));
        display: flex;
        justify-content: center;
        padding-inline: 8px;
        pointer-events: none;
        z-index: 1;
      }
      .list {
        display: flex;
        flex-direction: column;
        gap: 6px;
        align-items: center;
        max-inline-size: min(640px, 100%);
      }
      .notice {
        pointer-events: auto;
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        justify-content: center;
        gap: 4px 10px;
        padding: 6px 4px 6px 14px;
        border-radius: 12px;
        background: var(--mp-surface);
        color: var(--mp-fg);
        border: 1px solid var(--mp-border);
        border-inline-start: 4px solid var(--mp-warn);
        box-shadow: var(--mp-shadow);
        font-size: 13px;
        animation: dock-bounce 1s ease-out;
      }
      .text {
        overflow-wrap: anywhere;
      }
      .jump,
      .why {
        padding-block: 3px;
        white-space: nowrap;
      }
      .dismiss {
        inline-size: 32px;
        block-size: 32px;
      }
      /* Two or three upward hops of decreasing height, then rest. */
      @keyframes dock-bounce {
        0% {
          transform: translateY(0);
          opacity: 0;
        }
        8% {
          opacity: 1;
        }
        20% {
          transform: translateY(-28px);
          animation-timing-function: ease-in;
        }
        40% {
          transform: translateY(0);
        }
        55% {
          transform: translateY(-14px);
          animation-timing-function: ease-in;
        }
        70% {
          transform: translateY(0);
        }
        82% {
          transform: translateY(-5px);
          animation-timing-function: ease-in;
        }
        92%,
        100% {
          transform: translateY(0);
        }
      }
      @keyframes fade {
        from {
          opacity: 0;
        }
      }
      @media (prefers-reduced-motion: reduce) {
        .notice {
          animation: fade 150ms linear;
        }
      }
      @media (pointer: coarse), (max-width: 640px) {
        .jump {
          min-block-size: 44px;
        }
        .dismiss {
          inline-size: 44px;
          block-size: 44px;
        }
      }
      @media (max-width: 640px) {
        /* The drawer covers the whole map on phones; the notice sits over it, above the date bar. */
        :host {
          inset-inline: 0;
          z-index: 3;
        }
        .list {
          inline-size: 100%;
        }
        .notice {
          inline-size: 100%;
          justify-content: space-between;
        }
      }
    `,
  ];
}

customElements.define("mp-nodata-notice", MpNodataNotice);
