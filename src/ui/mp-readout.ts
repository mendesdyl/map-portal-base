// Cursor readout: latitude/longitude under the pointer plus the zoom level, top-right beside the zoom
// buttons. It keeps the last position when the pointer leaves, and shows the view centre until the first move.
import { html, css } from "lit";
import { MpElement } from "./base";
import { formatReadout } from "../core/format";
import type { AppState } from "../core/types";

export class MpReadout extends MpElement {
  static override properties = { ...MpElement.properties, pos: { state: true } };
  /** Last pointer position (lon, lat); null until the pointer first moves over the map. */
  declare pos: [number, number] | null;
  private off: (() => void) | null = null;

  constructor() {
    super();
    this.pos = null;
  }

  // Zoom and the (initial) centre come from the view in the store.
  protected override watches(next: AppState, prev: AppState): boolean {
    return next.view !== prev.view;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    // null means "pointer left the map": keep showing the last position.
    this.off = this.ctx.map.onCursor((p) => {
      if (p) this.pos = p;
    });
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.off?.();
  }

  override render() {
    const { view } = this.state;
    const [lon, lat] = this.pos ?? view.center;
    const r = formatReadout(lon, lat, view.zoom);
    return html`<div
      class="readout"
      role="region"
      aria-label="Map position and zoom level"
      aria-live="off"
      title=${this.pos ? "Pointer position and zoom level" : "Map centre and zoom level"}
    >
      <span class="pos">${r.pos}</span><span class="zoom"> z ${r.zoom}</span>
    </div>`;
  }

  static override styles = [
    ...MpElement.styles,
    css`
      .readout {
        font: 12px/1.4 var(--mp-mono);
        padding: 4px 8px;
        background: var(--mp-surface);
        border: 1px solid var(--mp-border);
        border-radius: 8px;
        text-align: end;
        white-space: nowrap;
        font-variant-numeric: tabular-nums;
        box-shadow: var(--mp-shadow);
      }
      .zoom {
        color: var(--mp-fg-muted);
      }
      /* Phones keep the zoom too; just a little tighter so the pair fits beside the zoom buttons. */
      @media (max-width: 640px) {
        .readout {
          font-size: 11px;
          padding: 3px 6px;
        }
      }
    `,
  ];
}

customElements.define("mp-readout", MpReadout);
