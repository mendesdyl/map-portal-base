// Bottom date control: step back/forward by the active layers' finest native step, pick a date,
// optional range end (To), time of day (used by sub-daily layers), and a scrubbable strip of recent days.
// Keyboard: [ and ] step the date anywhere outside text inputs.
import { html, css, nothing } from "lit";
import { MpElement } from "./base";
import { icon } from "./icons";
import type { AppState, IsoDate, IsoTime } from "../core/types";
import { setDate, setDateEnd } from "../core/actions";
import { isIsoDate, parseIsoDate, latestDate, stripWindow } from "../core/dates";
import { resolveUi } from "../core/ui";
import {
  atLatest,
  finestStep,
  slotsOfDay,
  snapDateTime,
  snapToStep,
  stepDate,
  subDailyLayers,
  type Step,
} from "../core/steps";
import {
  hourOptions,
  limitFor,
  minuteOptions,
  nearestAvailable,
  stepAvailable,
  unionSlots,
  type TimeOption,
} from "../core/slots";
import { latestSlotFor } from "../services/latestDates";
import {
  initialToOpen,
  pillLabel,
  pillText,
  compactQuery,
  isCollapsed,
  gainedSubDaily,
  readCollapsed,
  toHiddenWithValue,
  toToggleLabel,
  writeCollapsed,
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

export class MpDatebar extends MpElement {
  static override properties = {
    ...MpElement.properties,
    toOpen: { state: true },
    collapsed: { reflect: true, type: Boolean },
  };
  /** Ephemeral UI state: is the To control shown? (starts open when the URL carried d2=) */
  declare toOpen: boolean;
  /** Is the bar shown as its pill right now: the saved preference, or the automatic short-viewport rule. */
  declare collapsed: boolean;
  /** UI preference (localStorage, not the URL): the user retracted the bar. Never set by the automatic rule. */
  private pref = false;
  /** The viewport is shorter than app.json ui.dateBar.collapseBelowHeight. */
  private compact = false;
  /** The user opened the bar while the viewport was short; lasts until the viewport grows. */
  private peek = false;
  /** A layer with hours and minutes was just added: the bar is up until the user retracts it. */
  private reveal = false;
  /** Uids of the sub-daily layers last seen (null before the first look), to notice one being added. */
  private subUids: string[] | null = null;
  private compactMq: MediaQueryList | null = null;
  private toInit = false;
  private unsubSlots: (() => void) | null = null;

  constructor() {
    super();
    this.toOpen = false;
    this.collapsed = false;
  }

  private syncCollapsed(): void {
    this.collapsed = isCollapsed(this.pref, this.compact, this.peek, this.reveal);
  }

  private onCompact = (e: { matches: boolean }) => {
    this.compact = e.matches;
    if (!e.matches) this.peek = false;
    this.syncCollapsed();
  };

  private watchHeight(): void {
    const q = compactQuery(resolveUi(this.ctx.config.app).dateBarCollapseHeight);
    this.compactMq = q && window.matchMedia ? window.matchMedia(q) : null;
    this.compactMq?.addEventListener("change", this.onCompact);
    this.onCompact({ matches: this.compactMq?.matches ?? false });
  }

  protected override willUpdate(changed: Map<PropertyKey, unknown>): void {
    super.willUpdate(changed);
    if (!this.toInit && this.ctx) {
      this.toInit = true;
      this.toOpen = initialToOpen(this.state.dateEnd);
      this.pref = readCollapsed(this.ctx.storage.local);
      this.watchHeight();
      this.unsubSlots = this.ctx.slots.subscribe(() => this.requestUpdate());
    }
    if (this.ctx) {
      // Adding a layer with hours and minutes brings the bar up so its time controls are in view.
      const uids = this.subs().map((l) => l.inst.uid);
      if (gainedSubDaily(this.subUids, uids) && this.collapsed) {
        this.reveal = true;
        this.syncCollapsed();
      } else if (this.reveal && !uids.length) {
        // The last one went: back to the pill the preference asked for.
        this.reveal = false;
        this.syncCollapsed();
      }
      this.subUids = uids;
    }
  }

  protected override updated(): void {
    this.reconcileTime();
  }

  /** Sub-daily layers that follow the app date: they decide whether the time controls exist. */
  private subs() {
    return subDailyLayers(this.state, this.ctx.config);
  }

  /** Times with a file on `date` for those layers, snapped to the shown grid; null when unknown. */
  private available(date: IsoDate): IsoTime[] | null {
    const subs = this.subs();
    if (!subs.length) return null;
    const grid = finestStep(this.state, this.ctx.config);
    return unionSlots(
      subs.map((l) => this.ctx.slots.slotsFor(l.inst.id, date)),
      grid,
    );
  }

  /**
   * Keep the time consistent with the layers: no sub-daily layer means no time in the state (so no
   * stale THH:mmZ in the URL); otherwise a time with no file on the selected day moves to the nearest
   * slot that has one (same or earlier first, never past now). A day with no slots keeps its time.
   */
  private reconcileTime(): void {
    const s = this.state;
    const subs = this.subs();
    if (!subs.length) {
      if (s.time !== null)
        this.ctx.store.update((st) => (st.time === null ? st : setDate(st, st.date, null)));
      return;
    }
    this.ctx.slots.ensure();
    // No time yet means 00:00 on the map (and in the selects): move it only when 00:00 has no file that day.
    const current = s.time ?? ("00:00" as IsoTime);
    const grid = finestStep(s, this.ctx.config);
    const t = nearestAvailable(this.available(s.date), snapToStep(current, grid), limitFor(s.date));
    if (t && t !== current) this.ctx.store.update((st) => setDate(st, st.date, t));
  }

  private focusSoon(sel: string) {
    void this.updateComplete.then(() => this.renderRoot.querySelector<HTMLElement>(sel)?.focus());
  }

  private setCollapsed(on: boolean) {
    if (this.reveal) {
      // Retracting after a reveal goes back to what the saved preference and the height say.
      this.reveal = false;
      if (on) {
        this.syncCollapsed();
        if (!this.collapsed) this.setCollapsed(true);
        else this.focusSoon(".pill");
        return;
      }
    }
    if (this.compact && !this.pref) {
      // Short viewport: opening and closing is for this visit only; the saved preference stays.
      this.peek = !on;
    } else {
      this.pref = on;
      writeCollapsed(this.ctx.storage.local, on);
    }
    this.syncCollapsed();
    this.focusSoon(on ? ".pill" : ".collapse");
  }

  private toggleTo() {
    this.toOpen = !this.toOpen;
    if (this.toOpen) this.focusSoon("#end");
  }

  private clearTo() {
    this.ctx.store.update((st) => setDateEnd(st, null));
    this.toOpen = false;
    this.focusSoon(".to-toggle");
  }

  protected override watches(n: AppState, p: AppState): boolean {
    return n.date !== p.date || n.time !== p.time || n.dateEnd !== p.dateEnd || n.layers !== p.layers;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    // A landmark for the bar and for its collapsed pill alike.
    this.setAttribute("role", "region");
    this.setAttribute("aria-label", "Date selection");
    window.addEventListener("keydown", this.onKey);
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    window.removeEventListener("keydown", this.onKey);
    this.compactMq?.removeEventListener("change", this.onCompact);
    this.compactMq = null;
    this.unsubSlots?.();
    this.unsubSlots = null;
    this.toInit = false;
  }

  private onKey = (e: KeyboardEvent) => {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || !this.ctx?.scope.hears(e)) return;
    const t = e.composedPath()[0] as HTMLElement | undefined;
    if (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return;
    if (e.key === "[" || e.key === "]") {
      e.preventDefault();
      this.step(e.key === "]" ? 1 : -1);
    }
  };

  /** The slot one step away: the previous / next one with a file when a sub-daily layer is active. */
  private neighbour(dir: 1 | -1): { date: IsoDate; time: IsoTime | null } | null {
    const s = this.state;
    const fine = finestStep(s, this.ctx.config);
    if (!this.subs().length) return stepDate(s.date, s.time, fine, dir);
    const grid = slotsOfDay(fine);
    return stepAvailable(s.date, snapToStep(s.time ?? "00:00", fine), dir, (d) => this.available(d), grid);
  }

  step(dir: 1 | -1): void {
    // Stepping forward past today / now is a no-op (both paths clamp to now).
    const next = this.neighbour(dir);
    if (next) this.ctx.store.update((st) => setDate(st, next.date, next.time));
  }

  private onDate(e: Event) {
    const v = (e.target as HTMLInputElement).value;
    if (isIsoDate(v)) this.ctx.store.update((s) => setDate(s, v)); // future dates clamp to today
    // Re-sync the input when the clamped value equals the current state (no re-render happens).
    (e.target as HTMLInputElement).value = this.state.date;
  }

  /** Hour or minute picked: combine with the other part (an hour keeps the nearest minute that has a file). */
  private onTimePart(part: "hour" | "minute", e: Event) {
    const v = (e.target as HTMLSelectElement).value;
    const step = finestStep(this.state, this.ctx.config);
    this.ctx.store.update((s) => {
      const [hh = "00", mm = "00"] = snapToStep(s.time ?? "00:00", step).split(":");
      let next = part === "hour" ? `${v}:${mm}` : `${hh}:${v}`;
      if (part === "hour") {
        const avail = this.available(s.date);
        const inHour = slotsOfDay(step).filter((t) => t.startsWith(`${v}:`) && (!avail || avail.includes(t)));
        next = nearestAvailable(inHour, next, limitFor(s.date)) ?? next;
      }
      const r = snapDateTime(s.date, next, step);
      return setDate(s, r.date, r.time);
    });
    // Re-sync when the choice was clamped to now and the state did not change.
    this.requestUpdate();
  }

  /** The newest slot to jump to: the first sub-daily layer's latest, else today (daily). */
  private goLatest() {
    const s = this.state;
    const first = subDailyLayers(s, this.ctx.config)[0];
    const slot = first ? latestSlotFor(this.ctx.config, this.ctx.latest, first.inst.id) : null;
    this.ctx.store.update((st) =>
      slot ? setDate(st, slot.date, slot.time) : setDate(st, latestDate(), st.time),
    );
  }

  /**
   * Hour / minute selects, shown only while a sub-daily layer follows the date. They follow the finest
   * layer's slot grid; hours and minutes without a file that day are disabled (when the snapshot knows
   * the day), and so is anything later than now. An hourly-only grid has no minute select.
   */
  private timeControls(step: Step, date: IsoDate, time: IsoTime | null) {
    const slots = slotsOfDay(step);
    const [hh = "00", mm = "00"] = snapToStep(time ?? "00:00", step).split(":");
    const avail = this.available(date);
    const limit = limitFor(date);
    const hours = hourOptions(slots, avail, limit);
    const minutes = minuteOptions(slots, avail, hh, limit);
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

  private onEnd(e: Event) {
    const v = (e.target as HTMLInputElement).value;
    // Empty clears the range; a typed date is clamped to [date, latest] by setDateEnd.
    this.ctx.store.update((s) => setDateEnd(s, isIsoDate(v) ? v : null));
    (e.target as HTMLInputElement).value = this.state.dateEnd ?? "";
  }

  override render() {
    const s = this.state;
    const today = latestDate();
    const step = finestStep(s, this.ctx.config);
    const subDaily = this.subs().length > 0;
    // Rolling window centred on the selection, never past the latest selectable date.
    const days = stripWindow(s.date, today, resolveUi(this.ctx.config.app).dateStripDays);
    const atMax = subDaily ? this.neighbour(1) === null : atLatest(s.date, s.time, step);
    if (this.collapsed) {
      const text = pillText(s.date, s.time, subDaily);
      return html`<button
        class="pill"
        aria-label=${pillLabel(text, subDaily && !!s.time)}
        title="Show the date bar"
        @click=${() => this.setCollapsed(false)}
      >
        ${icon("calendar")}<span class="pill-text">${text}</span>${icon("expandLess")}
      </button>`;
    }
    return html`
      <div class="bar ${subDaily ? "" : "no-time"}" role="group" aria-label="Date">
        <button
          class="icon-btn"
          aria-label="Previous date"
          title="Previous ([)"
          @click=${() => this.step(-1)}
        >
          ${icon("chevronLeft")}
        </button>
        <label class="visually-hidden" for="date">Date (UTC)</label>
        <input id="date" type="date" .value=${s.date} max=${today} @change=${this.onDate} />
        ${subDaily ? this.timeControls(step, s.date, s.time) : nothing}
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
          ?disabled=${!subDaily && s.date === today}
          title=${subDaily ? "Today, at the newest time" : "Today"}
          @click=${() => (subDaily ? this.goLatest() : this.ctx.store.update((st) => setDate(st, today)))}
        >
          Today
        </button>
        <button
          class=${`icon-btn to-toggle ${toHiddenWithValue(this.toOpen, s.dateEnd) ? "has-value" : ""}`}
          aria-label=${toToggleLabel(this.toOpen, s.dateEnd)}
          title=${toToggleLabel(this.toOpen, s.dateEnd)}
          aria-expanded=${this.toOpen}
          aria-controls="to-control"
          @click=${this.toggleTo}
        >
          ${icon("calendar")}
        </button>
        <span class="to" id="to-control" ?hidden=${!this.toOpen}>
          <label for="end">To</label>
          <input
            id="end"
            type="date"
            title="Range end (UTC), optional: used by downloads. Empty = a single date."
            .value=${s.dateEnd ?? ""}
            min=${s.date}
            max=${today}
            @change=${this.onEnd}
          />
          <button
            class="icon-btn to-clear"
            aria-label="Clear the To date"
            title="Clear the To date"
            @click=${this.clearTo}
          >
            ${icon("close")}
          </button>
        </span>
        <ol class="strip" aria-label="Days around the selected date">
          ${days.map((d) => {
            const sel = d === s.date;
            const inRange = s.dateEnd !== null && d > s.date && d <= s.dateEnd;
            const date = parseIsoDate(d);
            return html`<li>
              <button
                class=${`day ${sel ? "sel" : ""} ${inRange ? "in-range" : ""}`}
                aria-pressed=${sel}
                aria-current=${sel ? "date" : nothing}
                title=${fmtLong.format(date)}
                @click=${() => this.ctx.store.update((st) => setDate(st, d))}
              >
                <span class="wd" aria-hidden="true">${fmtWeekday.format(date)}</span>
                <span aria-hidden="true">${fmtDay.format(date)}</span>
                <span class="visually-hidden">${fmtLong.format(date)}</span>
              </button>
            </li>`;
          })}
        </ol>
        <button
          class="icon-btn collapse"
          aria-label="Hide date bar"
          title="Hide date bar"
          @click=${() => this.setCollapsed(true)}
        >
          ${icon("expandMore")}
        </button>
      </div>
    `;
  }

  static override styles = [
    ...MpElement.styles,
    css`
      .bar {
        display: flex;
        align-items: center;
        gap: 4px;
        flex-wrap: wrap;
        justify-content: center;
        padding: 6px 8px;
        background: var(--mp-surface);
        border: 1px solid var(--mp-border);
        border-radius: 12px;
        box-shadow: var(--mp-shadow);
        max-inline-size: 100%;
      }
      .time {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        white-space: nowrap;
      }
      .time label,
      .utc {
        font-size: 12px;
        color: var(--mp-fg-muted);
      }
      .time-part {
        inline-size: auto;
        min-block-size: 32px;
        padding: 2px 4px;
      }
      /* Disabled: still readable (muted text on a flat surface), not faded below AA contrast. */
      .time-part:disabled {
        color: var(--mp-fg-muted);
        background: var(--mp-surface);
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
        background: var(--mp-accent);
        border: 1px solid var(--mp-surface);
      }
      .to-toggle[aria-expanded="true"] {
        background: var(--mp-accent-bg);
      }
      .pill {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        min-block-size: 36px;
        padding: 4px 12px;
        background: var(--mp-surface);
        color: var(--mp-fg);
        border: 1px solid var(--mp-border);
        border-radius: 999px;
        box-shadow: var(--mp-shadow);
        font-size: 13px;
        white-space: nowrap;
      }
      .pill:hover {
        background: var(--mp-hover);
      }
      .to {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        white-space: nowrap;
      }
      .to label {
        font-size: 12px;
        color: var(--mp-fg-muted);
      }
      .to-clear {
        inline-size: 32px;
        block-size: 32px;
      }
      .today {
        padding-block: 4px;
      }
      .today:disabled {
        opacity: 0.5;
        cursor: default;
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
        inline-size: 32px;
        min-block-size: 36px;
        padding-block: 2px;
        border-radius: 6px;
        font-size: 12px;
        line-height: 1.2;
        color: var(--mp-fg-muted);
        text-align: center;
      }
      @media (prefers-reduced-motion: no-preference) {
        .day {
          transition:
            background-color 0.15s,
            color 0.15s;
        }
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
      }
      .day.sel {
        background: var(--mp-accent);
        color: var(--mp-on-accent);
      }
      @media (max-width: 640px) {
        .pill {
          min-block-size: 40px;
        }
        .bar {
          gap: 2px 4px;
          padding: 4px 6px;
        }
        .icon-btn {
          inline-size: 40px;
          block-size: 40px;
        }
        .to-clear {
          inline-size: 40px;
          block-size: 40px;
        }
        .time-part,
        input[type="date"] {
          min-block-size: 40px;
        }
        /* Row 1: date, arrows, calendar; row 2: time and hide; row 3: To (with its clear button); row 4: the days
           (plus hide when there is no time row). */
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
