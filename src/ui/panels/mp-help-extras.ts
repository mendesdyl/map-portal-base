// Help panel additions: the "Take the tour" button and the active critical notices (listed here
// even after their banner was dismissed).
import { html, css } from "lit";
import { MpElement } from "../base";
import { criticalNotices, safeLinks } from "../../core/notices";
import { startTour } from "../../services/tourState";
import { maskKey } from "../../services/serviceKeys";

export class MpHelpExtras extends MpElement {
  private offKeys: (() => void) | null = null;

  protected override watches(): boolean {
    return false;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.offKeys = this.ctx?.keys.subscribe(() => this.requestUpdate()) ?? null;
    this.requestUpdate(); // a key may have changed while the panel was closed
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.offKeys?.();
    this.offKeys = null;
  }

  override render() {
    const cfg = this.ctx.config;
    const keyed = [...(cfg.services?.values() ?? [])].filter((s) => s.key);
    const critical = criticalNotices(cfg.notices?.notices ?? [], new Date());
    return html`
      ${
        cfg.tour?.steps.length
          ? html`<section>
              <h3>Tour</h3>
              <p>A short walk through the buttons, layers, date bar and legend.</p>
              <button class="btn primary" @click=${() => startTour()}>Take the tour</button>
            </section>`
          : ""
      }
      ${
        keyed.length
          ? html`<section class="keys">
              <h3>Service keys</h3>
              <p>
                Some services need your own key. It is saved only in this browser and sent only to that
                service.
              </p>
              <ul>
                ${keyed.map((s) => {
                  const key = this.ctx.keys.get(s.id);
                  const name = s.shortName ?? s.name;
                  const action = key ? "Change key" : "Add key";
                  return html`<li>
                    <span>${name}: ${key ? `key saved (${maskKey(key)})` : "no key saved"}</span>
                    <button
                      class="btn"
                      aria-label=${`${action} for ${name}`}
                      @click=${async () =>
                        (await import("../tools/mp-key-dialog")).openKeyDialog(this.ctx.keys, s)}
                    >
                      ${action}
                    </button>
                  </li>`;
                })}
              </ul>
            </section>`
          : ""
      }
      ${
        critical.length
          ? html`<section>
              <h3>Important notices</h3>
              <ul>
                ${critical.map(
                  (n) =>
                    html`<li>
                      <strong>${n.title}.</strong> ${n.text}
                      ${safeLinks(n.links).map(
                        (l) => html` <a href=${l.url} target="_blank" rel="noopener">${l.text}</a>`,
                      )}
                    </li>`,
                )}
              </ul>
            </section>`
          : ""
      }
    `;
  }

  static override styles = [
    ...MpElement.styles,
    css`
      :host {
        display: block;
        font-size: 14px;
        line-height: 1.5;
      }
      h3 {
        font-size: 13px;
        text-transform: uppercase;
        letter-spacing: 0.05em;
        color: var(--mp-fg-muted);
        margin: 16px 0 8px;
      }
      p {
        margin: 0 0 8px;
      }
      ul {
        margin: 0;
        padding-inline-start: 18px;
      }
      a {
        color: var(--mp-accent);
      }
      .keys li {
        margin-block-end: 8px;
      }
      .keys li span {
        display: block;
      }
      @media (pointer: coarse), (max-width: 640px) {
        .keys .btn {
          min-block-size: 44px;
        }
      }
    `,
  ];
}

customElements.define("mp-help-extras", MpHelpExtras);
