// First-visit invitation: "New here? Take a quick tour". Shown until it is dismissed or the tour
// has been started once (flag in localStorage). Text comes from tour.json.
import { html, css } from "lit";
import { MpElement } from "./base";
import { icon } from "./icons";
import { TOUR_SEEN_EVENT, markTourSeen, startTour, tourSeen } from "../services/tourState";

export class MpTourPrompt extends MpElement {
  static override properties = { ...MpElement.properties, shown: { state: true } };
  declare shown: boolean;

  constructor() {
    super();
    this.shown = !tourSeen();
  }

  protected override watches(): boolean {
    return false;
  }

  private onSeen = () => (this.shown = false);

  override connectedCallback(): void {
    super.connectedCallback();
    window.addEventListener(TOUR_SEEN_EVENT, this.onSeen);
  }
  override disconnectedCallback(): void {
    super.disconnectedCallback();
    window.removeEventListener(TOUR_SEEN_EVENT, this.onSeen);
  }

  override render() {
    const tour = this.ctx.config.tour;
    if (!tour || !tour.steps.length || !this.shown) return html``;
    return html`<section class="prompt" aria-label="Guided tour">
      <span class="msg">${tour.prompt.text}</span>
      <button class="btn primary" @click=${() => startTour()}>${tour.prompt.button}</button>
      <button
        class="icon-btn"
        aria-label=${tour.prompt.dismiss}
        title=${tour.prompt.dismiss}
        @click=${() => markTourSeen()}
      >
        ${icon("close")}
      </button>
    </section>`;
  }

  static override styles = [
    ...MpElement.styles,
    css`
      :host {
        display: block;
      }
      .prompt {
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 6px 6px 6px 12px;
        background: var(--mp-surface);
        border: 1px solid var(--mp-border);
        border-radius: 12px;
        box-shadow: var(--mp-shadow);
      }
      .msg {
        flex: 1 1 auto;
      }
    `,
  ];
}

customElements.define("mp-tour-prompt", MpTourPrompt);
