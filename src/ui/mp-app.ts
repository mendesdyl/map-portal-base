// App shell: floating icon groups, floating drawer with a pointer to its button, date bar, legend,
// cursor readout, source line and status.
// The map itself lives beside this element, so OpenLayers' CSS works in the light DOM.
import { html, css, nothing } from "lit";
import { MpElement } from "./base";
import { countIcon, icon } from "./icons";
import { railCue, railNudge, railPage, type RailCue } from "./railScroll";
import type { Shell } from "./context";
import { shownPanels, type PanelDef, type PanelElement } from "./panels";
import { resolveUi } from "../core/ui";
import type { AppState } from "../core/types";
import { COVERS_KEY, type Rect } from "../map/insets";
import "./mp-datebar";
import "./mp-legend";
import "./mp-readout";
import "./mp-map-tools";
import "./mp-attribution";
import "./tools/mp-point-popup";
import "./tools/mp-userdata-popup";
import "./mp-status";
import "./mp-nodata-notice";

export class MpApp extends MpElement implements Shell {
  static override properties = {
    ...MpElement.properties,
    open: { state: true },
    via: { state: true },
    fullMap: { state: true },
    cue: { state: true },
  };
  declare open: string | null;
  /** Id of the rail entry that opened `open` when it is not the panel's own button (Active layers). */
  declare via: string | null;
  /** Phone rail: which ends have buttons scrolled out of view (shows the chevrons). */
  declare cue: RailCue;
  declare fullMap: boolean;
  private panelEls = new Map<string, PanelElement>();
  private initialised = false;
  /** Somebody opened or closed a panel, or hid them all: the default panel must not come after that. */
  private chosen = false;
  /** Panel that was open when Full map was entered; restored by Show panels. */
  private restoreOpen: string | null = null;

  constructor() {
    super();
    this.open = null;
    this.via = null;
    this.fullMap = false;
    this.cue = { start: false, end: false };
  }

  /** Last rendered panel counts, so a state change only re-renders the shell when a count moved. */
  private counts = new Map<string, number | null>();
  private offCounts: (() => void)[] = [];

  // The shell re-renders on its own state, and when a panel's count changes; children subscribe themselves.
  protected override watches(next: AppState): boolean {
    return this.panels().some((p) => p.count && this.countOf(p, next) !== this.counts.get(p.id));
  }

  /** Panels that broke, by id: the console says so once for each. */
  private broken = new Set<string>();

  private report(p: PanelDef, e: unknown): void {
    if (!this.broken.has(p.id)) this.ctx.report(`Panel "${p.id}"`, e);
    this.broken.add(p.id);
  }

  /** The number on a panel's button; null for none, or when the panel cannot say. */
  private countOf(p: PanelDef, state: AppState): number | null {
    try {
      return p.count ? p.count.get(state, this.ctx) : null;
    } catch (e) {
      this.report(p, e);
      return null;
    }
  }

  private panels(): PanelDef[] {
    return shownPanels(this.ctx.registry.panels(), this.ctx.config.app.modules);
  }

  private ro: ResizeObserver | null = null;
  private railRo: ResizeObserver | null = null;

  override connectedCallback(): void {
    super.connectedCallback();
    window.addEventListener("resize", this.placeCaret);
    window.addEventListener("keydown", this.onKey);
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.ro?.disconnect();
    this.ro = null;
    this.railRo?.disconnect();
    this.railRo = null;
    this.offCounts.forEach((f) => f());
    this.offCounts = [];
    this.initialised = false;
    window.removeEventListener("resize", this.placeCaret);
    window.removeEventListener("keydown", this.onKey);
  }

  // Open app.json ui.defaultPanel once the context arrives.
  protected override willUpdate(changed: Map<PropertyKey, unknown>): void {
    super.willUpdate(changed);
    if (this.initialised || !this.ctx) return;
    this.initialised = true;
    this.chosen = false;
    // Tell the map layer what floats over it, so zoom-to-fit keeps targets in the clear area.
    this.ctx.map.map.set(COVERS_KEY, this.coveredRects);
    // Counts that live outside AppState (e.g. the cart) tell the shell when to re-render.
    for (const p of this.panels()) {
      try {
        const off = p.count?.subscribe?.(() => this.requestUpdate(), this.ctx);
        if (off) this.offCounts.push(off);
      } catch (e) {
        this.report(p, e);
      }
    }
    const id = resolveUi(this.ctx.config.app).defaultPanel;
    // On phones the drawer covers the whole map, so it stays closed until asked for.
    const phone = window.matchMedia?.("(max-width: 640px)").matches ?? false;
    const panel = id && !phone ? this.panelDef(id) : undefined;
    if (panel) void this.openDefault(panel);
  }

  /** Nobody asked for this one, so the focus is left where it is, and it gives way to what the user does. */
  private async openDefault(def: PanelDef): Promise<void> {
    const p = def.opens ? this.panelDef(def.opens.panel) : def;
    if (!p) return;
    // With its code there it is part of the first picture.
    if (p.load || !customElements.get(p.tag)) await this.load(p);
    if (!this.isConnected || this.chosen) return;
    this.open = p.id;
    this.via = def.opens ? def.id : null;
    await this.updateComplete;
    await this.drawn(p);
  }

  /** Rects (viewport px) of the UI over the map right now; hidden or empty elements measure zero and drop out. */
  private coveredRects = (): Rect[] => {
    const root = this.renderRoot;
    const els: (Element | null | undefined)[] = [
      root.querySelector(".group.top"),
      root.querySelector(".group.low"),
      root.querySelector("mp-datebar"),
      root.querySelector("mp-legend"),
      root.querySelector("mp-readout"),
      root.querySelector("mp-attribution"),
      ...Array.from(this.ctx.scope.root.querySelectorAll("mp-float-window"), (w) =>
        w.shadowRoot?.querySelector(".win"),
      ),
      ...Array.from(this.ctx.map.map.getTargetElement()?.querySelectorAll(".ol-control") ?? []),
    ];
    // On phones the drawer is full width and closes while drawing: fit to the visible map only.
    const phone = window.matchMedia?.("(max-width: 640px)").matches ?? false;
    if (!phone) els.push(root.querySelector(".drawer-pos"));
    return els.flatMap((e) => {
      if (!e) return [];
      const r = e.getBoundingClientRect();
      return [{ left: r.left, top: r.top, right: r.right, bottom: r.bottom }];
    });
  };

  /** The open drawer's box element (what windows with `anchor: "drawer"` dock to), or null when no drawer shows. */
  drawerElement(): HTMLElement | null {
    const el = this.renderRoot.querySelector<HTMLElement>("#drawer");
    return el && !el.hidden && el.getBoundingClientRect().width > 0 ? el : null;
  }

  /** The rail button that stands for the open panel: the entry that opened it, else the panel's own. */
  private railKey(): string | null {
    return this.open ? (this.via ?? this.open) : null;
  }

  /**
   * Open a panel by id (or close with null). Focus moves into the drawer. A rail entry with `opens`
   * (Active layers) opens another panel and asks it to reveal a section.
   */
  async openPanel(id: string | null, toggle = true): Promise<void> {
    this.chosen = true;
    const prevKey = this.railKey();
    const def = id ? this.panelDef(id) : undefined;
    const target = def?.opens?.panel ?? id;
    const closing = id === null || (toggle && prevKey === id);
    // A lazy panel's module must be defined before its element is created and focused.
    const loadDef = !closing && target ? this.panelDef(target) : undefined;
    if (loadDef) await this.load(loadDef);
    if (!this.isConnected) return; // the portal went while the code loaded
    this.open = closing ? null : target;
    this.via = closing || !def?.opens ? null : id;
    await this.updateComplete;
    if (this.open) {
      const el = this.panelEls.get(this.open);
      let handled = false;
      if (loadDef) await this.drawn(loadDef);
      if (!this.isConnected) return;
      try {
        if (def?.opens) handled = el?.reveal?.(def.opens.section) ?? false;
        if (!handled) el?.focusFirst?.();
      } catch (e) {
        if (loadDef) this.report(loadDef, e);
      }
      // A panel with nothing to focus yet (an empty cart) leaves focus on the rail: use the drawer title.
      if (
        !handled &&
        (!el?.focusFirst ||
          (this.shadowRoot?.activeElement as HTMLElement | null)?.hasAttribute("data-panel"))
      )
        this.renderRoot.querySelector<HTMLElement>("#drawer-title")?.focus();
    } else if (prevKey) {
      this.renderRoot.querySelector<HTMLElement>(`[data-panel="${prevKey}"]`)?.focus();
    }
  }

  setAside(): () => void {
    const key = this.railKey();
    if (!key) return () => {};
    void this.openPanel(null);
    return () => void this.openPanel(key);
  }

  private panelDef(id: string): PanelDef | undefined {
    return this.panels().find((p) => p.id === id);
  }

  /** Point the drawer's caret at the open panel's button (vertical centre of the button, in drawer space). */
  private placeCaret = () => {
    const root = this.renderRoot;
    const pos = root.querySelector<HTMLElement>(".drawer-pos");
    const key = this.railKey();
    const btn = key ? root.querySelector<HTMLElement>(`[data-panel="${key}"]`) : null;
    if (!pos || !btn || pos.hidden) return;
    const b = btn.getBoundingClientRect();
    const d = pos.getBoundingClientRect();
    const y = Math.min(Math.max(b.top + b.height / 2 - d.top, 20), Math.max(d.height - 20, 20));
    pos.style.setProperty("--caret-y", `${Math.round(y)}px`);
  };

  private railEl(): HTMLElement | null {
    return this.renderRoot.querySelector<HTMLElement>(".groups");
  }

  private measureRail = () => {
    const el = this.railEl();
    if (!el) return;
    const cue = railCue(el.scrollLeft, el.clientWidth, el.scrollWidth);
    if (cue.start !== this.cue.start || cue.end !== this.cue.end) this.cue = cue;
  };

  /** A focused rail button must not sit under a chevron: nudge the rail (Tab alone would leave it half covered). */
  private onRailFocus = (e: FocusEvent) => {
    const rail = this.railEl();
    const t = e.target;
    if (!rail || !(t instanceof HTMLElement)) return;
    // The chevron is 28px wide; read it when it is showing, else use that.
    const inset = Math.max(
      28,
      ...Array.from(this.renderRoot.querySelectorAll<HTMLElement>(".rail-more"), (m) => m.offsetWidth),
    );
    const dx = railNudge(t.getBoundingClientRect(), rail.getBoundingClientRect(), this.cue, inset);
    if (dx) rail.scrollBy({ left: dx });
  };

  /** Scroll the phone rail by most of its width toward the end (`1`) or start (`-1`). */
  private scrollRail(dir: 1 | -1): void {
    const el = this.railEl();
    if (!el) return;
    const rtl = getComputedStyle(el).direction === "rtl" ? -1 : 1;
    const calm = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    el.scrollBy({ left: dir * rtl * railPage(el.clientWidth), behavior: calm ? "auto" : "smooth" });
  }

  protected override updated(): void {
    const rail = this.railEl();
    if (rail && !this.railRo) {
      this.railRo = new ResizeObserver(this.measureRail);
      this.railRo.observe(rail);
    }
    this.measureRail();
    const pos = this.renderRoot.querySelector<HTMLElement>(".drawer-pos");
    if (pos && !this.ro) {
      this.ro = new ResizeObserver(this.placeCaret);
      this.ro.observe(pos);
    }
    this.placeCaret();
    // The panel's own content renders after this; with the height cap the drawer may already be at its
    // cap, so no resize fires. Place the caret again once it has laid out.
    requestAnimationFrame(this.placeCaret);
  }

  private onKey = (e: KeyboardEvent) => {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || !this.ctx?.scope.hears(e)) return;
    const t = e.composedPath()[0] as HTMLElement | undefined;
    const typing = t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
    if (e.key === "Escape" && this.open) {
      e.preventDefault();
      void this.openPanel(null);
      return;
    }
    if (typing) return;
    const panel = this.panels().find((p) => p.key === e.key);
    if (panel) {
      e.preventDefault();
      void this.openPanel(panel.id, false); // a shortcut for the open panel just moves focus into it
      return;
    }
    const tool = this.ctx.registry.mapTools().find((x) => x.key === e.key);
    if (tool) {
      e.preventDefault();
      tool.run(this.ctx, null);
    }
  };

  private panelEl(p: PanelDef): PanelElement {
    let el = this.panelEls.get(p.id);
    if (!el) {
      el = document.createElement(p.tag);
      this.hearErrors(p, el);
      this.panelEls.set(p.id, el);
    }
    el.ctx = this.ctx;
    return el;
  }

  /**
   * A Lit element draws itself again whenever it likes, and an error in that ends up in the browser's console by
   * itself, with whatever address it quotes. So this listens in where Lit starts to draw. Other elements only have
   * `updateComplete`, see drawn().
   */
  private hearErrors(p: PanelDef, el: PanelElement & { scheduleUpdate?: () => unknown }): void {
    const draw = el.scheduleUpdate;
    if (typeof draw !== "function") return;
    let broken = false;
    const stop = (e: unknown) => {
      broken = true;
      this.cannotShow(p, e);
    };
    el.scheduleUpdate = () => {
      if (broken) return;
      try {
        const done = draw.call(el);
        return done instanceof Promise ? done.catch(stop) : done;
      } catch (e) {
        stop(e);
      }
    };
  }

  /** Start fetching a lazy panel's code when its button is hovered or focused, so the click feels instant. */
  private preload(p: PanelDef): void {
    try {
      void p.load?.().catch(() => undefined);
    } catch {
      // Opening the panel says so.
    }
  }

  /** Panels that cannot be shown: the drawer says so instead. */
  private unshown = new Set<string>();

  private cannotShow(p: PanelDef, e: unknown): void {
    this.report(p, e);
    this.unshown.add(p.id);
    this.panelEls.delete(p.id); // the next try starts afresh
    this.requestUpdate();
  }

  /** Gets a lazy panel's code. Opening a panel that could not be shown tries again. */
  private async load(p: PanelDef): Promise<void> {
    this.unshown.delete(p.id);
    try {
      await p.load?.();
      if (!customElements.get(p.tag)) throw new Error(`there is no element <${p.tag}>`);
    } catch (e) {
      this.cannotShow(p, e);
    }
  }

  /** Waits until the open panel has drawn itself. When it cannot, the drawer says so. */
  private async drawn(p: PanelDef): Promise<void> {
    try {
      await this.panelEls.get(p.id)?.updateComplete;
    } catch (e) {
      this.cannotShow(p, e);
    }
    if (this.unshown.has(p.id)) await this.updateComplete;
  }

  /**
   * Phones only (hidden by CSS elsewhere): a chevron at an end of the rail that has buttons scrolled out of
   * view. It is a visible cue and a tap target. Keyboard and screen-reader users reach every rail button by
   * Tab, which scrolls it into view, so the chevron stays out of the tab order and the accessibility tree.
   */
  private railMore(end: "start" | "end", on: boolean) {
    return html`<button
      class=${`rail-more ${end}`}
      tabindex="-1"
      aria-hidden="true"
      data-rail-more=${end}
      ?hidden=${!on || this.fullMap}
      @click=${() => this.scrollRail(end === "end" ? 1 : -1)}
    >
      ${icon(end === "end" ? "chevronRight" : "chevronLeft")}
    </button>`;
  }

  private railButton(p: PanelDef) {
    const expanded = this.railKey() === p.id;
    const count = this.countOf(p, this.state);
    if (p.count) this.counts.set(p.id, count);
    const c = count === null ? undefined : p.count;
    const n = count ?? 0;
    // Badge mode names the count only when there is one; icon mode always does.
    const name =
      c && (c.mode === "icon" || n > 0) ? (c.name ?? ((l, k) => `${l} (${k})`))(p.label, n) : p.label;
    const title = p.key ? (c ? `${name}, shortcut ${p.key}` : `${p.label} (${p.key})`) : name;
    return html`<button
      class="icon-btn rail-btn"
      data-panel=${p.id}
      aria-label=${name}
      aria-expanded=${expanded}
      aria-controls="drawer"
      title=${title}
      @click=${() => this.openPanel(p.id)}
      @pointerenter=${() => this.preload(p)}
      @focus=${() => this.preload(p)}
    >
      ${c?.mode === "icon" ? countIcon(n) : icon(p.icon)}
      ${c?.mode === "badge" && n > 0 ? html`<span class="rail-badge" aria-hidden="true">${n}</span>` : nothing}
    </button>`;
  }

  override render() {
    const panels = this.panels();
    const current = panels.find((p) => p.id === this.open);
    return html`
      <div class="rail">
        <div class="groups" @scroll=${this.measureRail} @focusin=${this.onRailFocus}>
          <nav class="group top" aria-label="Tools" ?hidden=${this.fullMap}>
            ${panels.filter((p) => p.placement !== "bottom").map((p) => this.railButton(p))}
          </nav>
          <nav class="group low" aria-label="Help and map view" ?hidden=${this.fullMap}>
            ${panels.filter((p) => p.placement === "bottom").map((p) => this.railButton(p))}
            <button
              class="icon-btn"
              aria-label="Full map"
              title="Full map (hide panels)"
              data-action="full-map"
              @click=${() => this.setFull(true)}
            >
              ${icon("fullscreen")}
            </button>
          </nav>
        </div>
        ${this.railMore("start", this.cue.start)}${this.railMore("end", this.cue.end)}
      </div>
      <div
        class=${`drawer-pos${current?.placement === "bottom" ? " from-bottom" : ""}`}
        ?hidden=${!current || this.fullMap}
      >
        <span class="caret" aria-hidden="true"></span>
        <section
          id="drawer"
          class="drawer"
          role="region"
          aria-labelledby="drawer-title"
          ?hidden=${!current || this.fullMap}
        >
          ${
            current
              ? html`<header>
                    <h2 id="drawer-title" tabindex="-1">${current.label}</h2>
                    <button
                      class="icon-btn"
                      aria-label="Close panel"
                      title="Close (Esc)"
                      @click=${() => this.openPanel(null)}
                    >
                      ${icon("close")}
                    </button>
                  </header>
                  <div class="drawer-body">
                    ${
                      this.unshown.has(current.id)
                        ? html`<p role="alert">This panel could not be shown. Close it and try again.</p>`
                        : this.panelEl(current)
                    }
                  </div>`
              : nothing
          }
        </section>
      </div>
      ${
        this.fullMap
          ? html`<button class="btn restore" aria-label="Show panels" @click=${() => this.setFull(false)}>
              ${icon("fullscreen")} Show panels
            </button>`
          : nothing
      }
      <mp-status class=${current && !this.fullMap ? "beside-drawer" : ""} .ctx=${this.ctx}></mp-status>
      <mp-nodata-notice .ctx=${this.ctx}></mp-nodata-notice>
      <mp-readout .ctx=${this.ctx} ?hidden=${this.fullMap}></mp-readout>
      <mp-map-tools .ctx=${this.ctx} ?hidden=${this.fullMap}></mp-map-tools>
      <div class="bottombar" ?hidden=${this.fullMap}>
        <mp-datebar .ctx=${this.ctx}></mp-datebar>
        <mp-legend .ctx=${this.ctx}></mp-legend>
      </div>
      <mp-attribution .ctx=${this.ctx}></mp-attribution>
      <mp-point-popup .ctx=${this.ctx}></mp-point-popup>
      <mp-userdata-popup .ctx=${this.ctx}></mp-userdata-popup>
    `;
  }

  private async setFull(on: boolean) {
    this.chosen = true;
    if (on) this.restoreOpen = this.open;
    this.fullMap = on;
    this.open = on ? null : this.restoreOpen;
    this.ctx.scope.root.classList.toggle("full-map", on); // theme.css moves the scale lines
    await this.updateComplete;
    // Keep keyboard focus on the control that replaced the one just used.
    this.renderRoot.querySelector<HTMLElement>(on ? ".restore" : '[data-action="full-map"]')?.focus();
  }

  static override styles = [
    ...MpElement.styles,
    css`
      :host {
        /* The drawer's width, capped so its right edge stays within --mp-panel-max (app.json ui.maxPanelWidth). */
        --mp-drawer-w: min(
          320px,
          calc(100vw - var(--mp-drawer-x) - 8px),
          calc(var(--mp-panel-max) - var(--mp-drawer-x))
        );
        position: fixed;
        inset: 0;
        pointer-events: none;
        display: block;
        z-index: 10;
      }
      [hidden] {
        display: none !important;
      }
      .group,
      .drawer-pos,
      .bottombar > *,
      mp-readout,
      mp-map-tools,
      mp-attribution,
      .restore {
        pointer-events: auto;
      }
      mp-status {
        --mp-status-top: 52px;
        --mp-status-start: calc(var(--mp-bl-x));
      }
      mp-status.beside-drawer {
        --mp-status-start: calc(var(--mp-drawer-x) + var(--mp-drawer-w) + 8px);
      }
      /* Compact floating icon groups: panel buttons top-left, Help and Full map bottom-left. */
      .rail,
      .groups {
        display: contents;
      }
      .rail-more {
        display: none;
      }
      .group {
        position: absolute;
        inset-inline-start: 8px;
        display: flex;
        flex-direction: column;
        gap: 2px;
        padding: 4px;
        background: var(--mp-surface);
        border: 1px solid var(--mp-border);
        border-radius: 12px;
        box-shadow: var(--mp-shadow);
      }
      .rail-btn {
        position: relative;
      }
      .count-icon {
        box-sizing: border-box;
        display: grid;
        place-items: center;
        inline-size: 22px;
        block-size: 22px;
        border: 1.8px solid currentColor;
        border-radius: 50%;
        font:
          700 12px/1 system-ui,
          sans-serif;
        font-variant-numeric: tabular-nums;
      }
      .count-icon::after {
        content: attr(data-n);
      }
      .count-icon[data-len="2"] {
        font-size: 10.5px;
        letter-spacing: -0.3px;
      }
      .count-icon[data-len="3"] {
        font-size: 8px;
        letter-spacing: -0.4px;
      }
      .rail-badge {
        position: absolute;
        inset-block-start: 2px;
        inset-inline-end: 2px;
        min-inline-size: 16px;
        block-size: 16px;
        padding: 0 4px;
        box-sizing: border-box;
        border-radius: 8px;
        display: grid;
        place-items: center;
        font:
          700 10px/16px system-ui,
          sans-serif;
        background: var(--mp-accent);
        color: var(--mp-on-accent);
        pointer-events: none;
      }
      .group.top {
        inset-block-start: 8px;
      }
      .group.low {
        inset-block-end: calc(var(--mp-attr-h) + 8px);
      }
      .drawer-pos {
        position: absolute;
        /* Floating panel beside the top group: height fits its content, capped to leave the
           bottom-left stack (scale lines) free. The body scrolls. */
        inset-block-start: 8px;
        inset-inline-start: var(--mp-drawer-x);
        inline-size: var(--mp-drawer-w);
        max-block-size: min(
          calc(100% - 16px - var(--mp-attr-h) - var(--mp-bl-h)),
          max(var(--mp-panel-max-h), 240px)
        );
        display: flex;
        flex-direction: column;
        z-index: 2; /* above the date bar when Help grows up from the bottom */
        animation: slide 120ms ease-out;
      }
      /* Help sits in the bottom group: its drawer grows up from there. */
      .drawer-pos.from-bottom {
        inset-block: auto calc(var(--mp-attr-h) + 8px);
        max-block-size: min(calc(100% - 16px - var(--mp-attr-h)), max(var(--mp-panel-max-h), 240px));
      }
      /* It overlays the date bar and scale lines, so it must not let them show through. */
      .from-bottom .drawer,
      .from-bottom .caret {
        background: var(--mp-bg);
      }
      .drawer {
        flex: 0 1 auto;
        min-block-size: 0;
        background: var(--mp-surface);
        border: 1px solid var(--mp-border);
        border-radius: 12px;
        overflow: hidden;
        display: flex;
        flex-direction: column;
        box-shadow: var(--mp-shadow);
      }
      /* Pointer on the drawer's edge, level with the open panel's button. */
      .caret {
        position: absolute;
        inset-inline-start: -7px;
        inset-block-start: calc(var(--caret-y, 24px) - 6px);
        inline-size: 12px;
        block-size: 12px;
        z-index: 1;
        background: var(--mp-surface);
        border-inline-start: 1px solid var(--mp-border);
        border-block-end: 1px solid var(--mp-border);
        transform: rotate(45deg);
      }
      @keyframes slide {
        from {
          transform: translateX(-12px);
          opacity: 0;
        }
      }
      @media (prefers-reduced-motion: reduce) {
        .drawer-pos {
          animation: none;
        }
      }
      .drawer header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 8px 8px 8px 16px;
        border-block-end: 1px solid var(--mp-border);
      }
      h2 {
        font-size: 15px;
        margin: 0;
        font-weight: 600;
      }
      .drawer-body {
        flex: 1 1 auto;
        min-block-size: 0;
        overflow: auto;
        overscroll-behavior: contain;
        /* Thin but visible scrollbar that keeps its own gutter, so it never overlaps a row's (i) button. */
        scrollbar-width: thin;
        scrollbar-color: var(--mp-fg-muted) transparent;
        scrollbar-gutter: stable;
      }
      @supports not (scrollbar-width: thin) {
        .drawer-body::-webkit-scrollbar {
          inline-size: 8px;
        }
        .drawer-body::-webkit-scrollbar-thumb {
          background: var(--mp-fg-muted);
          border-radius: 4px;
          border: 2px solid transparent;
          background-clip: content-box;
        }
      }
      .bottombar {
        position: absolute;
        /* Clear of the bottom-left group and scale lines, and of the source line. */
        inset-inline: calc(var(--mp-bl-x) + var(--mp-bl-w) + 8px) 0;
        inset-block-end: var(--mp-attr-h);
        display: flex;
        align-items: flex-end;
        gap: 8px;
        padding: 8px;
      }
      mp-readout {
        position: absolute;
        /* Level with the first zoom button, right of the OL zoom control (8px + 40px + gap). */
        inset-block-start: 14px;
        inset-inline-end: 56px;
      }
      /* Under the zoom buttons. */
      mp-map-tools {
        position: absolute;
        inset-block-start: 96px;
        inset-inline-end: 8px;
      }
      mp-attribution {
        position: absolute;
        inset-inline-end: 0;
        max-inline-size: 100%;
        inset-block-end: 0;
        z-index: 1;
      }
      mp-datebar {
        flex: 1 1 auto;
        display: flex;
        justify-content: center;
        min-inline-size: 0;
      }
      /* Retracted to its pill: shrink to the pill, centred, so the map stays clickable around it. */
      mp-datebar[collapsed] {
        flex: 0 0 auto;
        margin-inline: auto;
      }
      mp-legend {
        flex: 0 1 auto;
      }
      .restore {
        position: absolute;
        inset-block-start: 8px;
        inset-inline-start: 8px;
        background: var(--mp-surface);
      }
      @media (max-width: 640px) {
        /* One row of icons at the top-left, clear of the zoom buttons; the readout sits under the row. When
           the buttons do not all fit (320 to 390px wide) the row scrolls, and a chevron at the end that has
           more buttons shows it and scrolls on tap. */
        .rail {
          display: block;
          position: absolute;
          inset-block-start: 8px;
          inset-inline-start: 8px;
          max-inline-size: calc(100vw - 8px - 56px - 8px);
          pointer-events: none;
        }
        .groups {
          display: flex;
          gap: 6px;
          overflow-x: auto;
          scrollbar-width: none;
          scroll-padding-inline: 32px;
          padding: 2px;
          margin: -2px;
          pointer-events: auto;
        }
        .groups::-webkit-scrollbar {
          display: none;
        }
        .rail-more {
          position: absolute;
          inset-block: 0;
          display: grid;
          place-items: center;
          inline-size: 28px;
          padding: 0;
          color: var(--mp-fg);
          background: var(--mp-surface);
          border: 1px solid var(--mp-border);
          border-radius: 12px;
          box-shadow: var(--mp-shadow);
          pointer-events: auto;
          cursor: pointer;
        }
        .rail-more.start {
          inset-inline-start: 0;
        }
        .rail-more.end {
          inset-inline-end: 0;
        }
        .group {
          position: static;
          flex: none;
          flex-direction: row;
        }
        .drawer-pos,
        .drawer-pos.from-bottom {
          inset: 56px 0 var(--mp-attr-h) 0;
          inline-size: auto;
          max-block-size: none;
          z-index: 2;
        }
        /* Below the scale line, so the two never overlap on a narrow screen. */
        mp-readout {
          inset-block-start: 84px;
        }
        mp-map-tools {
          inset-block-start: 116px;
        }
        .drawer {
          flex: 1 1 auto;
          background: var(--mp-bg); /* opaque: the map controls would show through the glass surface */
          border-radius: 12px 12px 0 0;
          border-inline: 0;
          border-block-end: 0;
        }
        .caret {
          display: none;
        }
        .bottombar {
          inset-inline-start: 0;
          flex-wrap: wrap;
        }
        mp-status {
          --mp-status-top: 116px;
          --mp-status-start: 8px;
        }
        /* The drawer covers the map on phones; messages sit over it. */
        mp-status.beside-drawer {
          --mp-status-start: 8px;
          z-index: 3;
        }
      }
    `,
  ];
}

customElements.define("mp-app", MpApp);
