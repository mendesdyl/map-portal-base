// "This layer has no data for this date": one notice per layer instance, just above the date bar, with a
// button that jumps to the layer's last day of data. It appears with a Dock-style bounce (two or three
// hops of decreasing height, then rest), or without any when movement is off. The model (which status
// messages count, where the jump goes) is pure and lives in services/noData.ts.
import { html, css, nothing } from "lit";
import { repeat } from "lit/directives/repeat.js";
import { MpElement } from "./base";
import { setWhen } from "../core/actions";
import { windowAt } from "../core/steps";
import type { AppState } from "../core/types";
import type { StatusEntry } from "../services/status";
import { jumpName, noDataNotices, type NoDataNotice } from "../services/noData";
import { icon } from "./icons";
import { openInfo } from "./tools/infoDialog";

export class MpNodataNotice extends MpElement {
  static override properties = { ...MpElement.properties, entries: { state: true } };
  declare entries: StatusEntry[];
  private off: (() => void) | null = null;

  constructor() {
    super();
    this.entries = [];
  }

  // Notices depend on the layers and the latest dates, not on every state change.
  protected override watches(next: AppState, prev: AppState): boolean {
    return next.layers !== prev.layers;
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.off?.();
    this.off = null;
  }

  protected override firstUpdated(): void {
    this.entries = this.ctx.status.list().filter((e) => e.noData);
    this.off = this.ctx.status.subscribe((l) => {
      this.entries = l.filter((e) => e.noData);
    });
  }

  protected override updated(): void {
    this.toggleAttribute("quiet", !this.renderRoot.querySelector(".notice"));
    this.askForRoom();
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
          html`<div
            class="notice glass"
            data-layer=${n.key}
            @animationend=${(e: Event) => (e.currentTarget as Element).classList.add("seen")}
          >
            <span class="text">${n.text}</span>
            <span class="acts">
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
            </span>
          </div>`,
      )}
    </div>`;
  }

  static override styles = [
    ...MpElement.styles,
    css`
      /* Centred in the cell that the shell gives it, above the date bar. */
      :host {
        display: flex;
        justify-content: center;
        min-inline-size: 0;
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
        gap: 4px 10px;
        padding: 6px 6px 6px 18px;
        font-size: 13.5px;
        animation: dock-bounce calc(1s * var(--mp-motion)) ease-out;
      }
      /* It would bounce again each time the shell tries out whether there is room for it. */
      .notice.seen {
        animation-duration: 0s;
      }
      .notice::before {
        border: max(1px, var(--mp-edge-w)) solid var(--mp-warn);
      }
      .text {
        overflow-wrap: anywhere;
      }
      /* Beside the text, or on a line of their own under it: the cross is always at the end. */
      .acts {
        flex: 1 0 auto;
        display: flex;
        align-items: center;
        gap: 10px;
      }
      .dismiss {
        margin-inline-start: auto;
      }
      /* The shell has too little room (roomKeeper.ts). */
      :host([squeezed]) .list {
        max-block-size: 100%;
        border-radius: var(--mp-r-card);
        overflow: auto;
        scrollbar-width: thin;
        scrollbar-color: var(--mp-fg-muted) transparent;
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
      @media (pointer: coarse) {
        .jump,
        .why {
          min-block-size: 44px;
        }
        .dismiss {
          inline-size: 44px;
          block-size: 44px;
        }
      }
      @container (max-width: 720px) {
        .list,
        .notice {
          inline-size: 100%;
        }
      }
    `,
  ];
}

customElements.define("mp-nodata-notice", MpNodataNotice);
