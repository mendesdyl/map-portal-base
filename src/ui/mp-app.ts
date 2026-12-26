// App shell: floating icon groups, floating drawer with a pointer to its button, date bar, legend,
// cursor readout, source line and status.
// The map itself lives beside this element, so OpenLayers' CSS works in the light DOM.
//
// Everything that floats on the map has its own cell of one grid, so nothing can cover anything else, however wide
// the portal is. The grid follows the portal's box (container queries), never the window. OpenLayers' own controls
// (zoom, scale lines) are outside this element: empty elements keep their places free.
import { html, css, nothing } from "lit";
import { MpElement } from "./base";
import { countIcon, icon } from "./icons";
import { RoomKeeper } from "./roomKeeper";
import { railCue, railNudge, railPage, type RailCue } from "./railScroll";
import type { Shell } from "./context";
import { shownPanels, type PanelDef, type PanelElement } from "./panels";
import { LOW, isNarrow } from "./theme/size";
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

/** Calls `fn` for every element in `el`, also in what its parts draw. */
function eachPart(el: Element, fn: (part: Element) => void): void {
  for (const side of [el, el.shadowRoot])
    for (const part of side?.querySelectorAll("*") ?? []) {
      fn(part);
      if (part.shadowRoot) eachPart(part, fn);
    }
}

export class MpApp extends MpElement implements Shell {
  static override properties = {
    ...MpElement.properties,
    open: { state: true },
    via: { state: true },
    fullMap: { state: true },
    cue: { state: true },
    drawer: { reflect: true },
    noticesOpen: { type: Boolean, reflect: true, attribute: "notices-open" },
  };
  declare open: string | null;
  /** Id of the rail entry that opened `open` when it is not the panel's own button (Active layers). */
  declare via: string | null;
  /** Phone rail: which ends have buttons scrolled out of view (shows the chevrons). */
  declare cue: RailCue;
  declare fullMap: boolean;
  /** Where the open drawer hangs, for the layout; null while none shows. */
  declare drawer: "top" | "bottom" | null;
  /**
   * The site notices were put aside and the user asked for them; ends when there is room for them. There may be none
   * even so: roomKeeper.ts says whether the bell is expanded.
   */
  declare noticesOpen: boolean;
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
    this.drawer = null;
    this.noticesOpen = false;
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
  private room: RoomKeeper | null = null;

  override connectedCallback(): void {
    super.connectedCallback();
    window.addEventListener("resize", this.placeCaret);
    window.addEventListener("keydown", this.onKey);
    // Moved in the page: there may be more room here, or less.
    if (this.hasUpdated) this.keepRoom();
  }

  private keepRoom(): void {
    this.room ??= new RoomKeeper(this, this.ctx.scope.root);
    this.room.settle();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.ro?.disconnect();
    this.ro = null;
    this.railRo?.disconnect();
    this.railRo = null;
    this.room?.stop();
    this.room = null;
    this.offCounts.forEach((f) => f());
    this.offCounts = [];
    this.initialised = false;
    window.removeEventListener("resize", this.placeCaret);
    window.removeEventListener("keydown", this.onKey);
  }

  // Open app.json ui.defaultPanel once the context arrives.
  protected override willUpdate(changed: Map<PropertyKey, unknown>): void {
    super.willUpdate(changed);
    if (!this.ctx) return;
    if (!this.initialised) this.start();
    const shown = this.open && !this.fullMap ? this.panelDef(this.open) : undefined;
    this.drawer = shown ? (shown.placement === "bottom" ? "bottom" : "top") : null;
  }

  private start(): void {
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
    // In a narrow portal the drawer covers the whole map, so it stays closed until asked for.
    const panel = id && !isNarrow(this.ctx.scope) ? this.panelDef(id) : undefined;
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
    // In a narrow portal the drawer is full width and closes while drawing: fit to the visible map only.
    if (!isNarrow(this.ctx.scope)) els.push(root.querySelector(".drawer-pos"));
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
    const calm = this.ctx.display.now().motion === "still";
    el.scrollBy({ left: dir * rtl * railPage(el.clientWidth), behavior: calm ? "auto" : "smooth" });
  }

  protected override updated(changed: Map<PropertyKey, unknown>): void {
    // theme.css moves or hides OpenLayers' controls with these.
    const { root } = this.ctx.scope;
    root.classList.toggle("full-map", this.fullMap);
    if (this.drawer) root.dataset["drawer"] = this.drawer;
    else delete root.dataset["drawer"];
    // Another panel starts at its top.
    if (changed.has("open")) this.renderRoot.querySelector(".drawer-body")?.scrollTo(0, 0);
    this.keepRoom();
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
      this.hearErrors(p, el, el);
      this.panelEls.set(p.id, el);
    }
    el.ctx = this.ctx;
    return el;
  }

  /**
   * A Lit element draws itself again whenever it likes, and an error in that ends up in the browser's console by
   * itself, with whatever address it quotes. So this listens in where Lit starts to draw, for the panel and for the
   * parts in it: they draw themselves after what holds them. Other elements only have `updateComplete`, see drawn().
   */
  private hearErrors(p: PanelDef, panel: Element, el: Element & { scheduleUpdate?: () => unknown }): void {
    const draw = el.scheduleUpdate;
    if (typeof draw !== "function" || this.heard.has(el)) return;
    this.heard.add(el);
    let broken = false;
    const stop = (e: unknown) => {
      broken = true;
      // Another part of it broke already: by now the panel may be there again, a new one.
      if (this.panelEls.get(p.id) !== panel) this.report(p, e);
      else this.cannotShow(p, e);
    };
    const drew = () => eachPart(el, (part) => this.hearErrors(p, panel, part));
    el.scheduleUpdate = () => {
      if (broken) return;
      try {
        const done = draw.call(el);
        if (done instanceof Promise) return done.then(drew, stop);
        drew();
      } catch (e) {
        stop(e);
      }
    };
  }
  private heard = new WeakSet<Element>();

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
   * Narrow portals only (hidden by CSS elsewhere): a chevron at an end of the rail that has buttons scrolled out of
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
      <div class="head">
        <slot></slot>
        <div class="cluster" ?hidden=${this.fullMap}>
          <span class="scale-space"></span>
          <mp-readout .ctx=${this.ctx}></mp-readout>
        </div>
        <mp-map-tools .ctx=${this.ctx} ?hidden=${this.fullMap}></mp-map-tools>
      </div>
      <div class="rail glass" ?hidden=${this.fullMap}>
        <div
          class="groups"
          ?data-more-start=${this.cue.start}
          ?data-more-end=${this.cue.end}
          @scroll=${this.measureRail}
          @focusin=${this.onRailFocus}
        >
          <nav class="group glass top" aria-label="Tools">
            ${panels.filter((p) => p.placement !== "bottom").map((p) => this.railButton(p))}
          </nav>
          <nav class="group glass low" aria-label="Help and map view">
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
        <button
          class="icon-btn bell"
          aria-label="Site notices"
          title="Site notices"
          aria-expanded="false"
          @click=${() => (this.noticesOpen = !this.noticesOpen)}
        >
          ${icon("bell")}
        </button>
      </div>
      <div class="drawer-pos" ?hidden=${!this.drawer}>
        <span class="caret" aria-hidden="true"></span>
        <section
          id="drawer"
          class="drawer glass"
          role="region"
          aria-labelledby="drawer-title"
          ?hidden=${!this.drawer}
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
          ? html`<button
              class="btn glass restore"
              aria-label="Show panels"
              @click=${() => this.setFull(false)}
            >
              ${icon("fullscreen")} Show panels
            </button>`
          : nothing
      }
      <span class="zoom-space"></span>
      <mp-status .ctx=${this.ctx}></mp-status>
      <mp-nodata-notice .ctx=${this.ctx}></mp-nodata-notice>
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
    await this.updateComplete;
    // Keep keyboard focus on the control that replaced the one just used.
    this.renderRoot.querySelector<HTMLElement>(on ? ".restore" : '[data-action="full-map"]')?.focus();
  }

  static override styles = [
    ...MpElement.styles,
    css`
      :host {
        --zoom-w: calc(var(--mp-btn) + 8px);
        --zoom-h: calc(2 * var(--mp-btn) + 8px);
        --body-min: 0px;
        position: absolute;
        inset: 0;
        z-index: 10;
        pointer-events: none;
        display: grid;
        padding: var(--mp-inset);
        padding-block-end: calc(var(--mp-attr-h) + var(--mp-inset));
        grid-template:
          [head] auto [status] auto [body] minmax(var(--body-min), 1fr)
          [note] auto [legend] auto [foot] auto [bottom] / [rail] auto
          [drawer] auto [mid] minmax(0, 1fr) [side] auto [zoom] var(--zoom-w) [end];
      }
      [hidden] {
        display: none !important;
      }
      .rail,
      .drawer-pos,
      .cluster,
      mp-map-tools,
      mp-attribution,
      .restore {
        pointer-events: auto;
      }

      /* ---- The icon groups: panel buttons at the top left, Help and Full map at the bottom left ---- */
      .rail {
        grid-area: head / rail / bottom;
        min-block-size: 0;
        margin-inline-end: var(--mp-gap);
        pointer-events: none;
      }
      .rail::before,
      .rail-more,
      .bell {
        display: none;
      }
      .groups {
        block-size: 100%;
        display: flex;
        flex-direction: column;
        justify-content: space-between;
        gap: var(--mp-gap);
      }
      .group {
        flex: none;
        display: flex;
        flex-direction: column;
        gap: 2px;
        padding: 5px;
        border-radius: var(--mp-r-panel);
        pointer-events: auto;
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
        font: 700 12px/1 var(--mp-font-family);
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
        inset-block-start: 0;
        inset-inline-end: 0;
        min-inline-size: 16px;
        block-size: 16px;
        padding: 0 4px;
        box-sizing: border-box;
        border-radius: 8px;
        display: grid;
        place-items: center;
        font: 700 10px/16px var(--mp-font-family);
        background: var(--mp-accent);
        color: var(--mp-on-accent);
        pointer-events: none;
      }

      /* ---- The drawer: as tall as its content, up to a limit; its body scrolls ---- */
      .drawer-pos {
        grid-area: head / drawer / foot;
        align-self: start;
        position: relative;
        inline-size: min(
          var(--mp-panel-w),
          calc(var(--mp-panel-max) - var(--mp-inset) - var(--mp-capsule) - var(--mp-gap))
        );
        max-block-size: min(100%, max(var(--mp-panel-max-h), 240px));
        margin-inline-end: var(--mp-gap);
        display: flex;
        flex-direction: column;
        animation: slide calc(120ms * var(--mp-motion)) ease-out;
      }
      /* Help is a button at the bottom: its drawer grows up from there, and the date bar makes room. */
      :host([drawer="bottom"]) .drawer-pos {
        grid-row-end: bottom;
        align-self: end;
      }
      .drawer {
        flex: 0 1 auto;
        min-block-size: 0;
        display: flex;
        flex-direction: column;
        border-radius: var(--mp-r-panel);
      }
      /* Points at the open panel's button. */
      .caret {
        position: absolute;
        inset-inline-start: -6px;
        inset-block-start: calc(var(--caret-y, 24px) - 7px);
        inline-size: 6px;
        block-size: 14px;
        background: var(--mp-veil);
        clip-path: polygon(100% 0, 100% 100%, 0 50%);
      }
      @keyframes slide {
        from {
          transform: translateX(-12px);
        }
      }
      .drawer header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 8px 9px 4px 18px;
      }
      h2 {
        font-size: 17px;
        margin: 0;
        font-weight: 700;
      }
      .drawer-body {
        flex: 1 1 auto;
        min-block-size: 0;
        padding-block-start: 2px; /* with the 2px of a panel, room for a focus ring */
        /* A panel that can shrink scrolls by itself, like the layer list. */
        display: flex;
        flex-direction: column;
        overflow: auto;
        overscroll-behavior: contain;
        border-end-start-radius: var(--mp-r-panel);
        border-end-end-radius: var(--mp-r-panel);
        scrollbar-width: thin;
        scrollbar-color: var(--mp-fg-muted) transparent;
      }
      .drawer-body > p {
        margin: 0;
        padding: 4px 18px 18px;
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
      .restore {
        grid-area: head / rail / auto / mid;
        align-self: start;
        margin-inline-end: var(--mp-gap);
        background: none;
        border: 0;
        min-block-size: var(--mp-capsule);
        border-radius: var(--mp-r-round);
      }

      /* ---- Along the top: notices, coordinates and map tools, on more lines when they do not fit on one ---- */
      .head {
        grid-area: head / mid / auto / zoom;
        display: flex;
        flex-wrap: wrap;
        align-items: flex-start;
        justify-content: flex-end;
        gap: var(--mp-gap);
        min-inline-size: 0;
        margin-inline-end: var(--mp-gap);
      }
      ::slotted(mp-notices) {
        flex: 1 1 340px;
        min-inline-size: 0;
        max-inline-size: 560px;
        margin-inline: auto;
      }
      .cluster {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 4px var(--mp-gap);
        min-block-size: var(--mp-capsule);
      }
      .cluster .scale-space {
        display: none;
      }
      mp-map-tools {
        min-inline-size: 0;
        max-inline-size: 100%;
      }
      .zoom-space {
        grid-area: head / zoom;
        block-size: var(--zoom-h);
      }

      /* ---- Messages ---- */
      mp-status {
        grid-area: status / mid / auto / side;
        /* The message under the pointer stays where it is (roomKeeper.ts). */
        margin-block: calc(var(--mp-gap) + var(--mp-before, 0px)) var(--mp-after, 0px);
      }
      mp-nodata-notice {
        grid-area: note / mid / auto / side;
        margin-block: var(--mp-gap);
      }
      /* Kept on the page while they say nothing: a screen reader only reads what comes into a list it knows. */
      :is(mp-status, mp-nodata-notice)[quiet] {
        margin-block: 0;
      }

      /* ---- Along the bottom: scale lines, date bar, legend ---- */
      .bottombar {
        display: contents;
      }
      mp-datebar {
        grid-area: foot / drawer / auto / side;
        margin-inline-start: calc(var(--mp-scale-w) + var(--mp-gap));
        min-inline-size: 0;
        display: flex;
        justify-content: center;
      }
      :host([drawer="bottom"]) mp-datebar {
        grid-column-start: mid;
        margin-inline-start: 0;
      }
      mp-legend {
        grid-area: status / side / bottom / end;
        align-self: end;
        justify-self: end;
        max-inline-size: 320px; /* not only in it: it would hang at the start of a wider box */
        max-block-size: 100%;
        margin-block-start: var(--mp-gap);
        margin-inline-start: var(--mp-gap);
      }
      mp-attribution {
        position: absolute;
        inset: auto 0 0;
      }

      /* No room for the legend beside the date bar: it goes above it. */
      @container (max-width: 1000px) {
        mp-datebar {
          grid-column-end: end;
        }
        mp-status,
        mp-nodata-notice {
          grid-column-end: end;
        }
        mp-legend {
          grid-area: legend / mid / auto / end;
          min-block-size: auto;
          max-block-size: 40cqh;
          margin-block: 0 var(--mp-gap);
        }
      }

      /* A low portal: the icon groups scroll. */
      @container (max-height: 520px) {
        .groups {
          overflow: auto;
          scrollbar-width: none;
        }
      }
      /* Lower: a panel takes all of the height, and the date bar goes beside it. Messages go beside the zoom buttons. */
      @container (max-height: 420px) {
        .drawer-pos {
          grid-row-end: bottom;
          max-block-size: 100%;
        }
        :host([drawer]) mp-datebar {
          grid-column-start: mid;
          margin-inline-start: 0;
        }
        .zoom-space {
          grid-area: head / zoom / body;
        }
        mp-status {
          grid-column-end: zoom;
          margin-inline-end: var(--mp-gap);
        }
      }
      /* There all of the panel scrolls as one, under its title: parts that scroll by themselves would be slits. */
      @container ${LOW} {
        .drawer-body {
          display: block;
        }
        .drawer header {
          padding-block: 4px 0;
        }
      }

      @container (max-width: 720px) {
        :host {
          grid-template:
            [head] auto [cluster] auto [banner] auto [status] auto [body] minmax(var(--body-min), 1fr)
            [tools] auto [legend] auto
            [note] auto [foot] auto [bottom] / [rail] minmax(0, 1fr) [split] minmax(0, auto) [zoom]
            var(--zoom-w) [end];
        }
        /* One row of icons at the top left. When the buttons do not all fit, the row scrolls; a chevron at the end
           that has more of them shows it, and scrolls on a tap. */
        .rail {
          grid-area: head / rail / auto / zoom;
          display: flex;
          min-block-size: auto;
          justify-self: start;
          max-inline-size: calc(100% - var(--mp-gap));
          border-radius: var(--mp-r-round);
        }
        .rail::before {
          display: block;
        }
        .groups {
          block-size: auto;
          min-inline-size: 0;
          flex-direction: row;
          justify-content: start;
          gap: 2px;
          overflow-x: auto;
          scrollbar-width: none;
          scroll-padding-inline: 34px;
          padding: 5px;
          border-radius: inherit;
          pointer-events: auto;
        }
        .groups::-webkit-scrollbar {
          display: none;
        }
        /* The site notices, while there is no room for them. It does not scroll with the others. */
        :host([data-bell]:not([drawer])) .bell {
          display: inline-grid;
          margin: 5px 5px 5px 0;
          pointer-events: auto;
        }
        :host([data-bell]:not([drawer])) .rail-more.end {
          inset-inline-end: calc(var(--mp-btn) + 8px);
        }
        /* What scrolls under a chevron fades out before it. */
        .groups {
          --from: 0px;
          --to: 0px;
          mask-image: linear-gradient(
            to right,
            transparent var(--from),
            #000 calc(var(--from) * 1.4),
            #000 calc(100% - var(--to) * 1.4),
            transparent calc(100% - var(--to))
          );
        }
        .groups[data-more-start] {
          --from: 30px;
        }
        .groups[data-more-end] {
          --to: 30px;
        }
        .group {
          flex-direction: row;
          padding: 0;
        }
        .group::before {
          display: none;
        }
        .rail-more {
          position: absolute;
          inset-block: 5px;
          display: grid;
          place-items: center;
          inline-size: 28px;
          border-radius: var(--mp-r-round);
          color: var(--mp-fg);
          pointer-events: auto;
        }
        .rail-more:hover {
          background: var(--mp-hover);
        }
        .rail-more.start {
          inset-inline-start: 3px;
        }
        .rail-more.end {
          inset-inline-end: 3px;
        }
        .restore {
          grid-area: head / rail;
          justify-self: start;
        }

        .head {
          display: contents;
        }
        ::slotted(mp-notices) {
          grid-area: banner / rail / auto / end;
          max-inline-size: none;
          margin: var(--mp-gap) 0 0;
        }
        ::slotted(mp-notices[quiet]) {
          margin: 0;
        }
        .zoom-space {
          grid-area: head / zoom / banner;
        }
        .cluster {
          grid-area: cluster / rail / auto / zoom;
          justify-content: space-between;
          min-block-size: auto;
          margin: var(--mp-gap) var(--mp-gap) 0 0;
        }
        /* The scale line sits right under the icons; the coordinates come beside it, or under it. */
        .cluster .scale-space {
          display: block;
          inline-size: 134px;
          block-size: 24px;
        }
        mp-status {
          grid-area: status / rail / auto / end;
          margin-inline-end: 0;
        }
        mp-nodata-notice {
          grid-area: note / rail / auto / end;
          margin-block: var(--mp-gap) 0;
        }
        mp-map-tools {
          grid-area: tools / split / auto / end;
          justify-self: end;
          margin-block-start: var(--mp-gap);
        }
        mp-legend {
          grid-area: legend / rail / auto / end;
          justify-self: start;
          max-inline-size: 100%;
          max-block-size: 45cqh;
          margin: var(--mp-gap) 0 0;
        }
        /* Only its button: that goes beside the map tools. */
        mp-legend[collapsed] {
          grid-area: tools / rail / auto / split;
          align-self: end;
        }
        mp-datebar,
        :host([drawer]) mp-datebar {
          grid-area: foot / rail / auto / end;
          margin: var(--mp-gap) 0 0;
        }

        /* An open panel takes the place of the map and of what is on it. Messages stay in view, under the panel:
           above it they would push it down and let it jump back under the finger. */
        :host([drawer]) {
          --body-min: 250px;
        }
        .drawer-pos,
        :host([drawer="bottom"]) .drawer-pos {
          grid-area: body / rail / tools / end;
          align-self: start;
          inline-size: auto;
          max-block-size: calc(100% - var(--mp-gap));
          margin: var(--mp-gap) 0 0;
        }
        :host([drawer]) mp-status {
          --mp-grows: up; /* for mp-status.ts: what comes goes above the message that has to stay */
          grid-area: legend / rail / auto / end;
        }
        .caret,
        :host([drawer]) :is(.cluster, .zoom-space, .bottombar, mp-map-tools) {
          display: none;
        }
        :host([drawer]) .rail {
          grid-column-end: end;
          max-inline-size: 100%;
          margin: 0;
        }
      }
      @container (max-width: 720px) and (max-height: 500px) {
        :host([drawer]) {
          --body-min: 160px;
        }
        /* Above the panel, so it would push it down and up again when a message needs the room. */
        :host([drawer]) ::slotted(mp-notices) {
          display: none;
        }
      }
      /* Small both ways, as at 400% zoom: a panel gets the row of the icons as well. */
      @container (max-width: 720px) and (max-height: 320px) {
        :host {
          --mp-gap: 6px; /* so that a site notice, the icons, the map tools and the date fit at 400% zoom */
        }
        :host([drawer]) .rail {
          display: none;
        }
      }

      /* ---- Too little height for everything: who gives way is in room.ts, roomKeeper.ts sets the attributes ---- */
      :host([data-aside~="coords"]) .cluster,
      :host([data-aside~="offer"]) ::slotted(mp-notices:not([says])),
      :host([data-aside~="zoom"]) .zoom-space,
      :host([data-aside~="tools"]) mp-map-tools,
      :host([data-aside~="legend"]) mp-legend,
      :host([data-aside~="notices"]) ::slotted(mp-notices),
      :host([data-aside~="nodata"]) mp-nodata-notice,
      :host([data-aside~="pill"]) mp-datebar,
      :host([data-aside~="rail"]) .rail {
        display: none;
      }
      :host([data-aside~="brief"]) mp-status:not([asks]) {
        margin-block: 0;
      }
      /* No less than this, and more when there is more. */
      ::slotted(mp-notices[squeezed]),
      :is(mp-nodata-notice, mp-datebar, mp-legend)[squeezed] {
        min-block-size: var(--mp-least);
      }
      @container (max-width: 1000px) {
        mp-legend[squeezed] {
          align-self: stretch;
        }
      }
      @container (min-width: 720.01px) {
        ::slotted(mp-notices[squeezed]) {
          max-block-size: var(--mp-least);
        }
      }
      :host([drawer]:is([data-squeeze="2"], [data-squeeze="3"])) {
        --body-min: 95px; /* the title, and 44px that scroll */
      }
      @media (forced-colors: active) {
        .caret {
          display: none;
        }
      }
    `,
  ];
}

customElements.define("mp-app", MpApp);
