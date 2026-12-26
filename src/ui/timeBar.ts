// What stands at the bottom of the portal to choose the time: the date bar (mp-datebar.ts), or a control that a
// feature brings in its place (mp-time-control.ts). Both are a landmark, retract to a pill, step with [ and ], and
// keep the window to what the layers on the map can show. What they draw while they are open is up to them.
import { css, html, type TemplateResult } from "lit";
import { setWhen } from "../core/actions";
import {
  gainedSubDaily,
  isCollapsed,
  neighbour,
  pillLabel,
  pillText,
  readCollapsed,
  settled,
  showsTime,
  writeCollapsed,
} from "../core/dateBar";
import { finestStep, slotLayers, subDailyLayers } from "../core/steps";
import { unionSlots } from "../core/slots";
import type { AppState, IsoDate, IsoTime, When } from "../core/types";
import { resolveUi } from "../core/ui";
import { sameWhen } from "../time/window";
import { MpElement } from "./base";
import { icon } from "./icons";
import { watchHeight } from "./theme/size";

export abstract class TimeBar extends MpElement {
  static override properties = {
    ...MpElement.properties,
    collapsed: { reflect: true, type: Boolean },
  };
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
  private ready = false;

  constructor() {
    super();
    this.collapsed = false;
  }

  /** What "Hide …" and "show …" say, as in "Hide date bar". */
  protected get barName(): string {
    return "date bar";
  }

  private syncCollapsed(): void {
    this.collapsed = isCollapsed(this.pref, this.compact, this.peek, this.reveal);
  }

  protected override follow() {
    const { config, scope, slots } = this.ctx;
    const least = resolveUi(config.app).dateBarCollapseHeight;
    return [
      watchHeight(scope, (height) => {
        this.compact = height < least;
        if (!this.compact) this.peek = false;
        this.syncCollapsed();
      }),
      slots.subscribe(() => this.requestUpdate()),
    ];
  }

  protected override willUpdate(changed: Map<PropertyKey, unknown>): void {
    super.willUpdate(changed);
    if (!this.ctx) return;
    if (!this.ready) {
      this.ready = true;
      this.pref = readCollapsed(this.ctx.storage.local);
      this.syncCollapsed();
    }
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

  protected override updated(): void {
    this.askForRoom();
    this.settle();
  }

  /** Layers with hours and minutes that follow the portal's window. */
  private subs() {
    return subDailyLayers(this.state, this.ctx.config);
  }

  /** Times with a file on `date` for the layers that show a slot, on the shown grid; null when unknown. */
  protected readonly available = (date: IsoDate): IsoTime[] | null => {
    const layers = slotLayers(this.state, this.ctx.config);
    if (!layers.length) return null;
    const grid = finestStep(this.state, this.ctx.config);
    return unionSlots(
      layers.map((l) => this.ctx.slots.slotsFor(l.inst.id, date)),
      grid,
    );
  };

  protected show(change: (s: AppState) => When): void {
    this.ctx.store.update((s) => setWhen(s, change(s)));
  }

  /** Keep the window to what the layers on the map can show (see `settled`). */
  private settle(): void {
    const { config, slots } = this.ctx;
    if (slotLayers(this.state, config).length) slots.ensure();
    const when = settled(this.state, config, this.available);
    if (!sameWhen(when, this.state.when)) this.show(() => when);
  }

  protected focusSoon(sel: string) {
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

  protected override watches(n: AppState, p: AppState): boolean {
    return !sameWhen(n.when, p.when) || n.layers !== p.layers;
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

  step(dir: 1 | -1): void {
    // Stepping forward past today / now is a no-op.
    const next = neighbour(this.state, this.ctx.config, dir, this.available);
    if (next) this.show(() => next);
  }

  /** What it shows while it is retracted. */
  protected pill(): TemplateResult {
    const { when } = this.state;
    const withTime = showsTime(this.state, this.ctx.config);
    const text = pillText(when, withTime);
    return html`<button
      class="pill glass"
      aria-label=${pillLabel(text, withTime && when.unit === "minute", this.barName)}
      title=${`Show the ${this.barName}`}
      @click=${() => this.setCollapsed(false)}
    >
      ${icon("calendar")}<span class="pill-text">${text}</span>${icon("expandLess")}
    </button>`;
  }

  /** The button that retracts it: the last one in the bar. */
  protected hideButton(): TemplateResult {
    const name = `Hide ${this.barName}`;
    return html`<button
      class="icon-btn collapse"
      aria-label=${name}
      title=${name}
      @click=${() => this.setCollapsed(true)}
    >
      ${icon("expandMore")}
    </button>`;
  }

  static override styles = [
    ...MpElement.styles,
    css`
      .bar {
        display: flex;
        border-radius: var(--mp-r-panel);
        max-inline-size: 100%;
        pointer-events: auto;
      }
      .pill {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        min-block-size: 40px;
        padding: 4px 16px;
        border-radius: var(--mp-r-round);
        font-size: 13.5px;
        font-weight: 600;
        white-space: nowrap;
        pointer-events: auto;
      }
      .pill:focus-visible {
        border-radius: var(--mp-r-round);
      }
      /* The shell has too little room for all of it (roomKeeper.ts). */
      :host([squeezed]) .bar {
        max-block-size: 100%;
      }
      :host([squeezed]) .fields {
        overflow: auto;
        scrollbar-width: thin;
        scrollbar-color: var(--mp-fg-muted) transparent;
      }
      @container (max-width: 720px) {
        .pill {
          min-block-size: 44px;
        }
        .icon-btn {
          inline-size: 40px;
          block-size: 40px;
        }
      }
    `,
  ];
}
