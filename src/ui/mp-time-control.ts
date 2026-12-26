// The place of the date bar when a feature brings a control of its own (timeControl.ts): the surface, the pill and the
// button that retracts it, with the feature's element in it.
import { css, html, nothing } from "lit";
import { hearErrors, loadElement } from "./drawing";
import { TimeBar } from "./timeBar";
import type { TimeControlDef, TimeControlElement } from "./timeControl";

export class MpTimeControl extends TimeBar {
  static override properties = {
    ...TimeBar.properties,
    control: { attribute: false },
    failed: { attribute: false },
    own: { state: true },
  };
  declare control: TimeControlDef;
  /** Called when the control cannot be shown. */
  declare failed: (e: unknown) => void;
  /** The feature's element, once its code is there. It stays the same one while it is retracted. */
  declare own: TimeControlElement | null;

  constructor() {
    super();
    this.own = null;
  }

  protected override get barName(): string {
    return this.control.name ?? "time control";
  }

  protected override firstUpdated(): void {
    void this.start();
  }

  private async start(): Promise<void> {
    try {
      await loadElement(this.control);
      const own = document.createElement(this.control.tag) as TimeControlElement;
      hearErrors(own, this.failed);
      own.ctx = this.ctx;
      this.own = own;
      await this.updateComplete;
      await own.updateComplete;
    } catch (e) {
      this.failed(e);
    }
  }

  override render() {
    if (this.collapsed) return this.pill();
    if (!this.own) return nothing;
    return html`<div class="bar glass">
      <div class="fields">
        <div class="own">${this.own}</div>
        ${this.hideButton()}
      </div>
    </div>`;
  }

  static override styles = [
    ...TimeBar.styles,
    css`
      .bar,
      .own {
        min-inline-size: 0;
      }
      .fields {
        display: flex;
        align-items: center;
        gap: 4px;
        min-inline-size: 0;
        box-sizing: border-box;
        padding-block: 7px;
        padding-inline: 16px 9px;
        border-radius: inherit;
      }
      /* The width that the element would like, or what there is. */
      .own {
        display: grid;
        grid-template-columns: minmax(0, max-content);
      }
      .own > * {
        max-inline-size: 100%;
      }
      .collapse {
        flex: none;
      }
      @container (max-width: 720px) {
        .fields {
          padding-block: 6px;
          padding-inline: 14px 6px;
        }
      }
    `,
  ];
}

customElements.define("mp-time-control", MpTimeControl);
