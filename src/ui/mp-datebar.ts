// Bottom date control: step back/forward by the active layers' finest native step, pick the day that the window
// ends on, its time of day (used by sub-daily layers), its length (when a layer takes a window) or its first day
// (From), and a scrubbable strip of recent days. What it does to the window is in core/dateBar.ts; the pill, the
// keys [ and ] and what else it shares with a control that takes its place are in timeBar.ts.
import { html, css, nothing } from "lit";
import { TimeBar } from "./timeBar";
import { icon } from "./icons";
import type { When } from "../core/types";
import { addDays, isIsoDate, parseIsoDate, latestDate, stripWindow, todayUtc } from "../core/dates";
import { resolveUi } from "../core/ui";
import { finestStep, slotLayers, slotsOfDay } from "../core/steps";
import { hourOptions, limitFor, minuteOptions, nearestAvailable, type TimeOption } from "../core/slots";
import { newestWindow } from "../services/latestDates";
import { endDay, hasDay, MAX_DAYS, moveEnd } from "../time/window";
import {
  atTime,
  fromHiddenWithValue,
  fromToggleLabel,
  fromValue,
  initialFromOpen,
  lengthFrom,
  lengthOptions,
  lengthValue,
  neighbour,
  isRange,
  shownTime,
  showsTime,
  windowFrom,
} from "../core/dateBar";

const TIME_HINT = "Time of day (UTC), used by hourly and 10-minute layers";
const fmtDay: Readonly<Intl.DateTimeFormat> = new Intl.DateTimeFormat("en", {
  day: "numeric",
  timeZone: "UTC",
});
const fmtWeekday: Readonly<Intl.DateTimeFormat> = new Intl.DateTimeFormat("en", {
  weekday: "narrow",
  timeZone: "UTC",
});
const fmtLong: Readonly<Intl.DateTimeFormat> = new Intl.DateTimeFormat("en", {
  dateStyle: "full",
  timeZone: "UTC",
});

export class MpDatebar extends TimeBar {
  static override properties = {
    ...TimeBar.properties,
    fromOpen: { state: true },
  };
  /** Ephemeral UI state: is the From control shown? (starts open when the URL carried several days) */
  declare fromOpen: boolean;
  /** Has it seen the window that the portal opened with? */
  private started = false;
  /** The last window that was no range: clearing From goes back to it. */
  private beforeRange: When | null = null;

  constructor() {
    super();
    this.fromOpen = false;
  }

  protected override willUpdate(changed: Map<PropertyKey, unknown>): void {
    super.willUpdate(changed);
    if (!this.ctx) return;
    if (!this.started) {
      this.started = true;
      this.fromOpen = initialFromOpen(this.state.when, this.lengths().length > 0);
    }
    if (!isRange(this.state.when)) this.beforeRange = this.state.when;
  }

  /** The lengths on offer; none when no layer on the map takes a window. */
  private lengths() {
    return lengthOptions(this.state, this.ctx.config);
  }

  private toggleFrom() {
    this.fromOpen = !this.fromOpen;
    if (this.fromOpen) this.focusSoon("#from");
  }

  private clearFrom() {
    this.show((s) => windowFrom(s.when, null, this.beforeRange));
    this.fromOpen = false;
    this.focusSoon(".to-toggle");
  }

  private onDate(e: Event) {
    const v = (e.target as HTMLInputElement).value;
    if (isIsoDate(v)) this.show((s) => moveEnd(s.when, v)); // future dates clamp to today
    // Re-sync the input when the clamped value equals the current state (no re-render happens).
    (e.target as HTMLInputElement).value = endDay(this.state.when);
  }

  /** Hour or minute picked: combine with the other part (an hour keeps the nearest minute that has a file). */
  private onTimePart(part: "hour" | "minute", e: Event) {
    const v = (e.target as HTMLSelectElement).value;
    const { config } = this.ctx;
    this.show((s) => {
      const [hh = "00", mm = "00"] = shownTime(s, config).split(":");
      let next = part === "hour" ? `${v}:${mm}` : `${hh}:${v}`;
      if (part === "hour" && slotLayers(s, config).length) {
        const day = endDay(s.when);
        const avail = this.available(day);
        const inHour = slotsOfDay(finestStep(s, config)).filter(
          (t) => t.startsWith(`${v}:`) && (!avail || avail.includes(t)),
        );
        next = nearestAvailable(inHour, next, limitFor(day)) ?? next;
      }
      return atTime(s, config, next);
    });
    // Re-sync when the choice was clamped to now and the state did not change.
    this.requestUpdate();
  }

  private onLength(e: Event) {
    const { value } = e.target as HTMLSelectElement;
    this.show((s) => lengthFrom(s.when, value));
    this.requestUpdate();
  }

  /**
   * Hour / minute selects, shown only while a layer needs them. They follow the finest
   * layer's slot grid; hours and minutes without a file that day are disabled (when the snapshot knows
   * the day), and so is anything later than now. An hourly-only grid has no minute select. A window that ends
   * between two steps, as one that ends now does, has its minute in the list too.
   */
  private timeControls() {
    const { config } = this.ctx;
    const date = endDay(this.state.when);
    const slots = slotsOfDay(finestStep(this.state, config));
    const [hh = "00", mm = "00"] = shownTime(this.state, config).split(":");
    const avail = this.available(date);
    const limit = limitFor(date);
    const hours = hourOptions(slots, avail, limit);
    const minutes = minuteOptions(slots, avail, hh, limit);
    if (minutes.length > 1 && !minutes.some((o) => o.value === mm)) {
      minutes.push({ value: mm, disabled: false, noData: false });
      minutes.sort((a, b) => Number(a.value) - Number(b.value));
    }
    const opt = (o: TimeOption, cur: string) =>
      html`<option value=${o.value} ?selected=${o.value === cur} ?disabled=${o.disabled}>
        ${o.noData ? `${o.value} (no data)` : o.value}
      </option>`;
    return html`<span class="time" title=${TIME_HINT}>
      <label for="hour">Hour</label>
      <select
        id="hour"
        class="time-part"
        aria-label="Hour (UTC)"
        title=${TIME_HINT}
        .value=${hh}
        @change=${(e: Event) => this.onTimePart("hour", e)}
      >
        ${hours.map((o) => opt(o, hh))}
      </select>
      ${
        minutes.length > 1
          ? html`<label for="minute">Min</label>
              <select
                id="minute"
                class="time-part"
                aria-label="Minute (UTC)"
                title=${TIME_HINT}
                .value=${mm}
                @change=${(e: Event) => this.onTimePart("minute", e)}
              >
                ${minutes.map((o) => opt(o, mm))}
              </select>`
          : html`<span aria-hidden="true">:${mm}</span>`
      }
      <span class="utc">UTC</span>
    </span>`;
  }

  private onFrom(e: Event) {
    const v = (e.target as HTMLInputElement).value;
    // Empty takes the range away; a typed date is brought into the 31 days up to the end.
    this.show((s) => windowFrom(s.when, isIsoDate(v) ? v : null, this.beforeRange));
    (e.target as HTMLInputElement).value = fromValue(this.state.when);
  }

  private lengthControl() {
    const options = this.lengths();
    if (!options.length) return nothing;
    const value = lengthValue(this.state.when);
    return html`<span class="length">
      <label for="length">Length</label>
      <select
        id="length"
        class="time-part"
        title="How much time the map shows, up to the date"
        .value=${value}
        @change=${this.onLength}
      >
        ${options.map((o) => html`<option value=${o.value} ?selected=${o.value === value}>${o.label}</option>`)}
      </select>
    </span>`;
  }

  override render() {
    const { state: s } = this;
    const { config } = this.ctx;
    const { when } = s;
    const end = endDay(when);
    const withTime = showsTime(s, config);
    // West of Greenwich the UTC day can be a day later than the user's. Only minutes can say how far it has come.
    const latest = when.unit === "minute" ? todayUtc() : latestDate();
    // Rolling window centred on the selection, never past the latest selectable date.
    const days = stripWindow(end, latest, resolveUi(config.app).dateStripDays);
    const atMax = neighbour(s, config, 1, this.available) === null;
    if (this.collapsed) return this.pill();
    return html`
      <div class="bar glass ${withTime ? "" : "no-time"}" role="group" aria-label="Date">
        <div class="fields">
          <button
            class="icon-btn"
            aria-label="Previous date"
            title="Previous ([)"
            @click=${() => this.step(-1)}
          >
            ${icon("chevronLeft")}
          </button>
          <label class="visually-hidden" for="date">Date (UTC)</label>
          <input id="date" type="date" .value=${end} max=${latest} @change=${this.onDate} />
          ${withTime ? this.timeControls() : nothing}
          <button
            class="icon-btn"
            aria-label="Next date"
            title="Next (])"
            ?disabled=${atMax}
            aria-disabled=${atMax ? "true" : "false"}
            @click=${() => this.step(1)}
          >
            ${icon("chevronRight")}
          </button>
          <button
            class="btn today"
            ?disabled=${!withTime && end === latest}
            title=${withTime ? "Today, at the newest time" : "Today"}
            @click=${() => this.show((st) => newestWindow(st, config, this.ctx.latest))}
          >
            Today
          </button>
          ${this.lengthControl()}
          <button
            class=${`icon-btn to-toggle ${fromHiddenWithValue(this.fromOpen, when) ? "has-value" : ""}`}
            aria-label=${fromToggleLabel(this.fromOpen, when)}
            title=${fromToggleLabel(this.fromOpen, when)}
            aria-expanded=${this.fromOpen}
            aria-controls="from-control"
            @click=${this.toggleFrom}
          >
            ${icon("calendar")}
          </button>
          <span class="to" id="from-control" ?hidden=${!this.fromOpen}>
            <label for="from">From</label>
            <input
              id="from"
              type="date"
              title="First day (UTC), optional: used by downloads and by layers that show several days. Empty = a single day."
              .value=${fromValue(when)}
              min=${addDays(end, 1 - MAX_DAYS)}
              max=${end}
              @change=${this.onFrom}
            />
            <button
              class="icon-btn to-clear"
              aria-label="Clear the From date"
              title="Clear the From date"
              @click=${this.clearFrom}
            >
              ${icon("close")}
            </button>
          </span>
          <div class="end">
            <ol class="strip" aria-label="Days around the selected date">
              ${days.map((d) => {
                const sel = d === end;
                const inRange = !sel && hasDay(when, d);
                const date = parseIsoDate(d);
                return html`<li>
                  <button
                    class=${`day ${sel ? "sel" : ""} ${inRange ? "in-range" : ""}`}
                    aria-pressed=${sel}
                    aria-current=${sel ? "date" : nothing}
                    title=${fmtLong.format(date)}
                    @click=${() => this.show((st) => moveEnd(st.when, d))}
                  >
                    <span class="wd" aria-hidden="true">${fmtWeekday.format(date)}</span>
                    <span aria-hidden="true">${fmtDay.format(date)}</span>
                    <span class="visually-hidden">${fmtLong.format(date)}</span>
                  </button>
                </li>`;
              })}
            </ol>
            ${this.hideButton()}
          </div>
        </div>
      </div>
    `;
  }

  static override styles = [
    ...TimeBar.styles,
    css`
      .fields {
        display: flex;
        align-items: center;
        gap: 4px;
        flex-wrap: wrap;
        justify-content: center;
        padding: 7px 9px;
        border-radius: inherit;
      }
      .time,
      .length,
      .to {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        white-space: nowrap;
      }
      .length {
        margin-inline-start: 6px;
      }
      .to label {
        margin-inline-end: 3px;
      }
      :is(.time, .length, .to) label,
      .utc {
        font-size: 12px;
        color: var(--mp-fg-muted);
      }
      .time-part {
        inline-size: auto;
        padding: 2px 26px 2px 9px;
      }
      /* Disabled: still readable, not faded below AA contrast. */
      .time-part:disabled {
        color: var(--mp-fg-muted);
        background: none;
        border-style: dashed;
        opacity: 1;
        cursor: not-allowed;
      }
      .to[hidden] {
        display: none;
      }
      .to-toggle {
        position: relative;
      }
      .to-toggle.has-value::after {
        content: "";
        position: absolute;
        inset-block-start: 4px;
        inset-inline-end: 4px;
        inline-size: 8px;
        block-size: 8px;
        border-radius: 50%;
        background: var(--mp-accent-mark);
      }
      .to-clear {
        inline-size: 32px;
        block-size: 32px;
      }
      input[type="date"] {
        font-weight: 600;
        font-variant-numeric: tabular-nums;
      }
      /* The days and the hide button stay on one row. */
      .end {
        display: flex;
        align-items: center;
        gap: 4px;
      }
      .strip {
        display: flex;
        gap: 2px;
        list-style: none;
        margin: 0 0 0 8px;
        padding: 0;
      }
      .day {
        display: grid;
        align-content: center;
        inline-size: 34px;
        min-block-size: 37px;
        padding-block: 2px;
        border-radius: var(--mp-r-field);
        font-size: 12px;
        line-height: 1.2;
        color: var(--mp-fg-muted);
        text-align: center;
      }
      .day {
        transition:
          background-color calc(0.15s * var(--mp-motion)),
          color calc(0.15s * var(--mp-motion));
      }
      .day:hover {
        background: var(--mp-hover);
        color: var(--mp-fg);
      }
      .day .wd {
        font-size: 10px;
      }
      .day.in-range {
        background: var(--mp-accent-bg);
        color: var(--mp-fg);
      }
      .day.sel {
        background: var(--mp-accent);
        color: var(--mp-on-accent);
        box-shadow: inset 0 0 0 1px var(--mp-accent-mark);
      }
      @media (forced-colors: active) {
        .day.sel {
          forced-color-adjust: none;
          background: Highlight;
          color: HighlightText;
        }
        .day.in-range:not(:focus-visible) {
          outline: 1px solid Highlight;
          outline-offset: -1px;
        }
      }
      /* Small both ways, as at 400% zoom: the date and its arrows do without the row of days. */
      @container (max-width: 720px) and (max-height: 320px) {
        .strip {
          display: none;
        }
      }
      @container (max-width: 720px) {
        .fields {
          gap: 2px 3px;
          padding: 6px;
        }
        .today {
          padding-inline: 11px;
        }
        .to-clear {
          inline-size: 40px;
          block-size: 40px;
        }
        .time-part,
        input[type="date"] {
          min-block-size: 40px;
        }
        .end {
          display: contents;
        }
        /* First the date with its arrows, Today, the length and the calendar, on two rows when they need them; then a
           row for the time and hide; From with its clear button; the days (plus hide when there is no time row). */
        .to {
          flex: 1 1 100%;
          justify-content: center;
          order: 2;
        }
        .time {
          flex: 1 1 auto;
          justify-content: center;
          order: 1;
        }
        .collapse {
          order: 1;
        }
        .strip {
          order: 2;
        }
        /* The five days take a full row of equal 40px+ touch targets. */
        .strip {
          flex: 1 1 100%;
          margin: 0;
          gap: 4px;
        }
        .strip li {
          flex: 1 1 0;
          min-inline-size: 0;
        }
        .day {
          inline-size: 100%;
          min-block-size: 40px;
        }
        /* No time controls (no sub-daily layer): the hide button ends the days row instead of a row of its own. */
        .no-time .strip {
          flex: 1 1 calc(100% - 48px);
        }
        .no-time .collapse {
          order: 3;
        }
      }
    `,
  ];
}

customElements.define("mp-datebar", MpDatebar);
