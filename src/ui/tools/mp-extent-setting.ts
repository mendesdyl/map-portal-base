// Download extent: global, the current map view, or a rectangle drawn on the map (or typed in).
// Shown in the download menu and the cart panel; both edit the same setting.
import { html, css, nothing } from "lit";
import { MpElement } from "../base";
import type { AppState, Extent4326 } from "../../core/types";
import { GLOBAL_EXTENT, extentLabel, formatCoord, type ExtentMode } from "../../services/dataAccess";
import type { DownloadSettings } from "../../services/downloadSettings";
import { extentTools } from "../../map/extentTools";
import { bindExtentOverlay, currentExtent, downloadSettings, hideDrawerForDrawing } from "./dataAccessState";

const MODES: { id: ExtentMode; label: string }[] = [
  { id: "global", label: "Global" },
  { id: "view", label: "Current map view" },
  { id: "box", label: "Drawn rectangle" },
];
const SIDES = ["West", "South", "East", "North"] as const;
const LIMITS: [number, number][] = [
  [-180, 180],
  [-90, 90],
  [-180, 180],
  [-90, 90],
];

export class MpExtentSetting extends MpElement {
  static override properties = {
    ...MpElement.properties,
    drawing: { state: true },
    settings: { state: true },
    problem: { state: true },
  };
  declare drawing: boolean;
  declare settings: DownloadSettings;
  declare problem: string;
  private off: (() => void) | null = null;
  private uid = Math.random().toString(36).slice(2, 8);

  constructor() {
    super();
    this.drawing = false;
    this.settings = downloadSettings.get();
    this.problem = "";
  }

  protected override watches(n: AppState, p: AppState): boolean {
    return n.view !== p.view; // the "current map view" readout follows the map
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.off = downloadSettings.subscribe((s) => (this.settings = s));
    this.settings = downloadSettings.get();
    if (this.ctx) bindExtentOverlay(this.ctx);
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.off?.();
    if (this.drawing) extentTools(this.ctx.map).cancelDraw();
  }

  protected override willUpdate(changed: Map<PropertyKey, unknown>): void {
    super.willUpdate(changed);
    if (changed.has("ctx") && this.ctx) bindExtentOverlay(this.ctx);
  }

  private draw() {
    const tools = extentTools(this.ctx.map);
    if (this.drawing) {
      tools.cancelDraw();
      this.drawing = false;
      return;
    }
    this.drawing = true;
    this.dispatchEvent(new CustomEvent("mp-draw-start", { bubbles: true, composed: true }));
    const restore = hideDrawerForDrawing();
    const finish = () => {
      this.drawing = false;
      this.dispatchEvent(new CustomEvent("mp-draw-end", { bubbles: true, composed: true }));
      restore();
    };
    tools.draw((box) => {
      downloadSettings.setBox(box);
      finish();
    }, finish);
  }

  private edit(i: number, raw: string) {
    const cur = [...(this.settings.box ?? currentExtent(this.ctx))] as Extent4326;
    const v = Number(raw);
    const [lo, hi] = LIMITS[i] ?? [-180, 180];
    if (raw.trim() === "" || !Number.isFinite(v) || v < lo || v > hi) {
      this.problem = `${SIDES[i]} must be a number from ${lo} to ${hi}.`;
      return;
    }
    this.problem = "";
    cur[i] = v;
    if (cur[0] >= cur[2] || cur[1] >= cur[3]) {
      this.problem = "West must be less than East and South less than North.";
      return;
    }
    downloadSettings.setBox(cur);
  }

  private clear() {
    extentTools(this.ctx.map).cancelDraw();
    this.drawing = false;
    this.problem = "";
    downloadSettings.setBox(null);
  }

  override render() {
    const s = this.settings;
    const name = `extent-${this.uid}`;
    const shown: Extent4326 = s.mode === "global" ? GLOBAL_EXTENT : currentExtent(this.ctx);
    return html`<fieldset>
      <legend>Download extent</legend>
      ${MODES.map(
        (m) =>
          html`<label class="opt">
            <input
              type="radio"
              name=${name}
              value=${m.id}
              .checked=${s.mode === m.id}
              @change=${() => {
                this.problem = "";
                downloadSettings.setMode(m.id);
              }}
            />
            ${m.label}
          </label>`,
      )}
      <p class="muted summary">
        ${
          s.mode === "box" && !s.box
            ? html`No rectangle yet. Draw one on the map or type its edges; until then the current view is
                used.<br />`
            : nothing
        }
        ${extentLabel(shown)}
      </p>
      ${
        s.mode === "box"
          ? html`<div class="box">
              <div class="coords">
                ${SIDES.map(
                  (side, i) =>
                    html`<label
                      >${side}
                      <input
                        type="number"
                        step="any"
                        inputmode="decimal"
                        .value=${formatCoord(shown[i] ?? 0)}
                        @change=${(e: Event) => this.edit(i, (e.target as HTMLInputElement).value)}
                      />
                    </label>`,
                )}
              </div>
              <div class="actions">
                <button class="btn" aria-pressed=${this.drawing} @click=${() => this.draw()}>
                  ${this.drawing ? "Cancel drawing" : "Draw on map"}
                </button>
                <button class="btn" ?disabled=${!s.box} @click=${() => this.clear()}>Clear</button>
              </div>
              <p class="muted" role="status">
                ${
                  this.problem
                    ? html`<span class="error">${this.problem}</span>`
                    : this.drawing
                      ? "Drag on the map to draw the rectangle. Esc cancels."
                      : ""
                }
              </p>
            </div>`
          : nothing
      }
    </fieldset>`;
  }

  static override styles = [
    ...MpElement.styles,
    css`
      :host {
        display: block;
      }
      fieldset {
        border: 1px solid var(--mp-border);
        border-radius: 10px;
        margin: 0;
        padding: 6px 10px 8px;
        font-size: 13px;
      }
      legend {
        padding: 0 4px;
        font-weight: 600;
      }
      .opt {
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 4px 0;
        min-block-size: 28px;
        cursor: pointer;
      }
      .summary {
        margin: 4px 0;
        font-size: 12px;
        font-variant-numeric: tabular-nums;
      }
      .coords {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 6px;
      }
      .coords label {
        display: grid;
        gap: 2px;
        font-size: 12px;
      }
      .coords input {
        inline-size: 100%;
        min-inline-size: 0;
      }
      .actions {
        display: flex;
        gap: 6px;
        flex-wrap: wrap;
        margin-block-start: 8px;
      }
      .actions .btn[aria-pressed="true"] {
        background: var(--mp-accent-bg);
        border-color: var(--mp-accent);
      }
      .actions .btn:disabled {
        opacity: 0.5;
        cursor: default;
      }
      [role="status"] {
        margin: 4px 0 0;
        min-block-size: 1.4em;
        font-size: 12px;
      }
      .error {
        color: var(--mp-error);
      }
    `,
  ];
}

customElements.define("mp-extent-setting", MpExtentSetting);
