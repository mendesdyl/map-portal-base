// "Display" in the Help panel: colours, surfaces and movement of this portal. "Follow my system" is the default.
import { css, html, nothing } from "lit";
import { MpElement } from "../base";
import type { DisplayChoice } from "../theme/display";

const FOLLOW = ["system", "Follow my system"] as const;
const SETTINGS = {
  colours: { label: "Colours", options: [FOLLOW, ["light", "Light"], ["dark", "Dark"]] },
  surfaces: {
    label: "Panels",
    options: [FOLLOW, ["glass", "Glass"], ["solid", "Solid"], ["contrast", "High contrast"]],
  },
  motion: { label: "Movement", options: [FOLLOW, ["full", "On"], ["still", "Off"]] },
} as const satisfies {
  [K in keyof DisplayChoice]: { label: string; options: readonly (readonly [DisplayChoice[K], string])[] };
};

export class MpDisplaySettings extends MpElement {
  protected override watches(): boolean {
    return false;
  }

  protected override follow() {
    this.requestUpdate(); // the system may have changed while the panel was closed
    return [this.ctx.display.subscribe(() => this.requestUpdate())];
  }

  private setting(key: keyof DisplayChoice) {
    const { label, options } = SETTINGS[key];
    const chosen = this.ctx.display.choice()[key];
    return html`<label for=${key}>${label}</label>
      <select
        id=${key}
        @change=${(e: Event) => this.ctx.display.choose({ [key]: (e.target as HTMLSelectElement).value })}
      >
        ${options.map(([value, text]) => html`<option value=${value} ?selected=${value === chosen}>${text}</option>`)}
      </select>`;
  }

  override render() {
    const { display } = this.ctx;
    const noGlass = display.choice().surfaces === "glass" && display.now().surface !== "glass";
    return html`<div class="settings">
        ${display.themeFixed ? nothing : this.setting("colours")} ${this.setting("surfaces")}
        ${this.setting("motion")}
      </div>
      <p class="muted" role="status">
        ${noGlass ? "Glass is not possible with this browser or its colour settings." : nothing}
      </p>`;
  }

  static override styles = [
    ...MpElement.styles,
    css`
      :host {
        display: block;
      }
      .settings {
        display: grid;
        grid-template-columns: max-content minmax(0, 1fr);
        align-items: center;
        gap: 6px 14px;
      }
      select {
        min-inline-size: 0;
      }
      p {
        margin: 6px 0 0;
        font-size: 13px;
      }
      @media (pointer: coarse) {
        select {
          min-block-size: 44px;
        }
      }
    `,
  ];
}

customElements.define("mp-display-settings", MpDisplaySettings);
