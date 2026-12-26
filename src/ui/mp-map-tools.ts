// The toolbar for the whole map: one button per map tool that a feature brought. Nothing shows without one.
import { css, html, nothing } from "lit";
import { MpElement } from "./base";
import { icon } from "./icons";
import type { MapTool } from "./registry";

export class MpMapTools extends MpElement {
  protected override watches(): boolean {
    return false; // the tools of a portal never change
  }

  private button(t: MapTool) {
    return html`<button
      type="button"
      class="icon-btn"
      data-tool=${t.id}
      aria-label=${t.label}
      aria-keyshortcuts=${t.key ?? nothing}
      title=${t.key ? `${t.label} (${t.key})` : t.label}
      @click=${(e: Event) => t.run(this.ctx, e.currentTarget as HTMLElement)}
    >
      ${icon(t.icon)}
    </button>`;
  }

  override render() {
    const tools = this.ctx.registry.mapTools();
    if (!tools.length) return nothing;
    // A group of ordinary buttons, each its own tab stop: "toolbar" would promise arrow keys.
    return html`<div class="tools glass">
      <div class="row" role="group" aria-label="Map tools">${tools.map((t) => this.button(t))}</div>
    </div>`;
  }

  static override styles = [
    ...MpElement.styles,
    css`
      :host([hidden]) {
        display: none;
      }
      .tools {
        border-radius: var(--mp-r-round);
      }
      /* With many tools in a narrow portal the row scrolls. */
      .row {
        display: flex;
        gap: 1px;
        padding: 5px 7px;
        overflow-x: auto;
        scrollbar-width: none;
        border-radius: inherit;
      }
    `,
  ];
}

customElements.define("mp-map-tools", MpMapTools);
