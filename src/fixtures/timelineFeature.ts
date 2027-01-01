// A feature for tests only: a small timeline in the place of the date bar, written as a portal would.
import { css, html } from "lit";
import { endDay, MpElement, moveEnd, sameWhen, setWhen, type AppState, type Feature } from "../index";

const DAY_MS = 86_400_000;
const DAYS = 30;
/** How the control goes wrong: its code does not come, it cannot be drawn, or not any more after a change. */
export type Fault = "no code" | "at once" | "later";

const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

class Timeline extends MpElement {
  declare fault: Fault | undefined;
  private draws = 0;

  protected override watches(next: AppState, prev: AppState): boolean {
    return !sameWhen(next.when, prev.when);
  }

  private go(e: Event): void {
    const day = isoDay(Date.now() - (DAYS - Number((e.target as HTMLInputElement).value)) * DAY_MS);
    this.ctx.store.update((s) => setWhen(s, moveEnd(s.when, day)));
  }

  override render() {
    this.draws++;
    if (this.fault === "at once" || (this.fault === "later" && this.draws > 1))
      throw new Error("no timeline");
    const day = endDay(this.state.when);
    const ago = Math.round((Date.parse(isoDay(Date.now())) - Date.parse(day)) / DAY_MS);
    return html`<label for="day">Day</label>
      <input
        id="day"
        type="range"
        max=${DAYS}
        .value=${String(DAYS - ago)}
        aria-valuetext=${day}
        @input=${this.go}
      />
      <output for="day">${day}</output>`;
  }

  static override styles = [
    ...MpElement.styles,
    css`
      :host {
        display: flex;
        align-items: center;
        gap: 10px;
        inline-size: 640px;
      }
      input {
        flex: 1;
        min-inline-size: 60px;
        block-size: 40px;
        accent-color: var(--mp-accent);
      }
      output {
        white-space: nowrap;
      }
    `,
  ];
}

export function timelineFeature(fault?: Fault): Feature {
  return {
    id: "timeline",
    setup: (api) =>
      api.timeControl({
        tag: "test-timeline",
        name: "timeline",
        load: async () => {
          if (fault === "no code") throw new Error("HTTP 404");
          Timeline.prototype.fault = fault;
          if (!customElements.get("test-timeline")) customElements.define("test-timeline", Timeline);
        },
      }),
  };
}
