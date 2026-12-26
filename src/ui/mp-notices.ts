// Notices banner: active notices from notices.json, in one card at the top of the map; the shell gives it its place.
// Dismissed ids live in localStorage. The first-visit tour prompt is at the bottom of the same card.
import { html, css, nothing } from "lit";
import { MpElement } from "./base";
import { icon } from "./icons";
import { activeNotices, safeLinks, type Notice } from "../core/notices";
import "./mp-tour-prompt";

const LABEL = { info: "Notice", warning: "Warning", critical: "Critical notice" } as const;

export class MpNotices extends MpElement {
  protected override watches(): boolean {
    return false;
  }

  private timer = 0;

  protected override follow() {
    const again = () => this.requestUpdate();
    return [this.ctx.notices.subscribe(again), this.ctx.tour.onSeen(again)];
  }

  override connectedCallback(): void {
    super.connectedCallback();
    // A notice can start or end while the page is open.
    this.timer = window.setInterval(() => this.requestUpdate(), 60_000);
  }
  override disconnectedCallback(): void {
    super.disconnectedCallback();
    window.clearInterval(this.timer);
  }

  protected override updated(): void {
    this.toggleAttribute("says", Boolean(this.renderRoot.querySelector(".list")));
    this.toggleAttribute("quiet", !this.renderRoot.querySelector(".card"));
    this.askForRoom();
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
              @click=${() => this.ctx.notices.dismiss(n.id)}
            >
              ${icon("close")}
            </button>`
          : ""
      }
    </li>`;
  }

  override render() {
    const { config, notices, tour } = this.ctx;
    const list = activeNotices(config.notices?.notices ?? [], new Date(), notices.dismissed());
    if (!list.length && (tour.seen() || !config.tour?.steps.length)) return nothing;
    return html`<div class="card glass">
      <div class="stack">
        ${
          list.length
            ? html`<ul class="list" aria-label="Notices">
                ${list.map((n) => this.item(n))}
              </ul>`
            : nothing
        }
        <mp-tour-prompt .ctx=${this.ctx}></mp-tour-prompt>
      </div>
    </div>`;
  }

  static override styles = [
    ...MpElement.styles,
    css`
      :host {
        display: flex;
      }
      .card {
        flex: 1;
        min-inline-size: 0;
        display: flex;
        pointer-events: auto;
      }
      /* The shell has no room for the offer of a tour (roomKeeper.ts): it is in Help too. */
      :host([terse]) :is(mp-tour-prompt, .card:not(:has(.list))) {
        display: none;
      }
      .stack {
        flex: 1;
        min-inline-size: 0;
        max-block-size: 45cqh;
        overflow: auto;
        border-radius: inherit;
      }
      .list {
        list-style: none;
        margin: 0;
        padding: 6px;
        display: grid;
        gap: 6px;
      }
      .notice {
        position: relative;
        display: flex;
        align-items: flex-start;
        gap: 8px;
        padding: 5px 0 5px 18px;
        background: var(--mp-well);
        border: 1px solid var(--mp-well-line);
        border-radius: var(--mp-r-well);
        font-size: 13.5px;
      }
      /* How serious it is: a bar beside the text. Along the rounded edge it would be a crescent. */
      .notice::before {
        content: "";
        position: absolute;
        inset-block: 13px;
        inset-inline-start: 7px;
        border-inline-start: 4px solid var(--mp-accent-mark);
        border-radius: 2px;
      }
      .notice.warning::before {
        border-color: var(--mp-warn);
      }
      .notice.critical::before {
        border-color: var(--mp-error);
      }
      .body {
        flex: 1 1 auto;
        min-inline-size: 0;
        overflow-wrap: anywhere;
        padding-block: 8px;
      }
    `,
  ];
}

customElements.define("mp-notices", MpNotices);
