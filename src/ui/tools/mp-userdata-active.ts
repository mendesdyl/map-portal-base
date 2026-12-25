// "My data" part of the "On the map" section: the user's own layers beside the portal's, with the
// same hide / remove controls. Titles are the file names.
import { css, html, nothing } from "lit";
import { icon } from "../icons";
import { UserDataElement } from "./userDataBase";
import { MpElement } from "../base";

export class MpUserDataActive extends UserDataElement {
  override render() {
    const layers = this.userLayers;
    const t = this.tools;
    if (!t || !layers.length) return nothing;
    return html`<section aria-label="My data layers">
      <h3>My data</h3>
      <ul>
        ${layers.map(
          (l) =>
            html`<li data-user-layer=${l.id}>
              <button
                class="icon-btn"
                aria-label=${l.visible ? `Hide ${l.title}` : `Show ${l.title}`}
                aria-pressed=${!l.visible}
                @click=${() => t.data.setVisible(l.id, !l.visible)}
              >
                ${icon(l.visible ? "visible" : "hidden")}
              </button>
              <span class="title">${l.title}</span>
              ${
                l.notSaved
                  ? html`<span
                      class="warn"
                      title="Too big to save in this browser; it will be gone after a reload"
                      >not saved</span
                    >`
                  : nothing
              }
              <button class="icon-btn" aria-label=${`Remove ${l.title}`} @click=${() => t.data.remove(l.id)}>
                ${icon("delete")}
              </button>
            </li>`,
        )}
      </ul>
    </section>`;
  }

  static override styles = [
    ...MpElement.styles,
    css`
      :host {
        display: block;
      }
      section {
        padding: 4px 8px 16px;
      }
      h3 {
        margin: 0;
        padding: 6px 8px;
        font-size: 12px;
        font-weight: 600;
        color: var(--mp-fg-muted);
      }
      ul {
        list-style: none;
        margin: 0;
        padding: 0;
        display: grid;
        gap: 6px;
      }
      li {
        display: flex;
        align-items: center;
        gap: 4px;
        border: 1px solid var(--mp-line);
        border-radius: var(--mp-r-well);
        padding: 4px;
        background: var(--mp-hover);
      }
      .title {
        flex: 1;
        font-size: 13px;
        overflow-wrap: anywhere;
      }
      .warn {
        font-size: 11px;
        color: var(--mp-warn);
      }
    `,
  ];
}

customElements.define("mp-userdata-active", MpUserDataActive);
