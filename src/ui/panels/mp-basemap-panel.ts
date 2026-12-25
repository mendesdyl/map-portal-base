// Basemap picker (radio group).
import { html, css } from "lit";
import { MpElement } from "../base";
import type { AppState } from "../../core/types";
import { setBasemap } from "../../core/actions";
import { registerPanel } from "../panels";

export class MpBasemapPanel extends MpElement {
  protected override watches(n: AppState, p: AppState): boolean {
    return n.basemap !== p.basemap;
  }

  focusFirst(): void {
    this.renderRoot.querySelector<HTMLInputElement>("input:checked")?.focus();
  }

  override render() {
    const current = this.state.basemap;
    return html`<fieldset>
      <legend class="visually-hidden">Basemap</legend>
      ${this.ctx.config.app.basemaps.map(
        (b) =>
          html`<label class="opt">
            <input
              type="radio"
              name="basemap"
              .checked=${b.id === current}
              @change=${() => this.ctx.store.update((s) => setBasemap(s, b.id))}
            />
            <span>
              ${b.title}
              <small class="muted"
                >${b.url.includes("{date}") ? "Follows the selected date. " : ""}${b.attribution}</small
              >
            </span>
          </label>`,
      )}
    </fieldset>`;
  }

  static override styles = [
    ...MpElement.styles,
    css`
      fieldset {
        border: 0;
        margin: 0;
        padding: 8px;
        display: grid;
        gap: 4px;
      }
      .opt {
        display: flex;
        gap: 10px;
        align-items: flex-start;
        padding: 8px;
        border-radius: 8px;
        cursor: pointer;
        font-size: 14px;
      }
      .opt:hover {
        background: var(--mp-hover);
      }
      .opt input {
        accent-color: var(--mp-accent);
        margin-block-start: 3px;
      }
      small {
        display: block;
        font-size: 11px;
        margin-block-start: 2px;
      }
    `,
  ];
}

customElements.define("mp-basemap-panel", MpBasemapPanel);
registerPanel({
  id: "basemaps",
  label: "Basemaps",
  icon: "map",
  tag: "mp-basemap-panel",
  order: 30,
  key: "b",
});
