// Guided tour: a spotlight around one part of the UI and a small non-modal dialog with its
// explanation. Steps come from tour.json; targets are shadow-DOM selector paths resolved by
// core/tour.ts, so no component carries tour-specific attributes.
import { html, css, nothing } from "lit";
import { MpElement } from "./base";
import { listPanels } from "./panels";
import type { MpApp } from "./mp-app";
import {
  placePopover,
  planSteps,
  resolveStep,
  resolveTarget,
  spotRect,
  type Placement,
  type Rect,
  type TourStep,
  type TreeNode,
} from "../core/tour";
import { START_TOUR_EVENT, markTourSeen } from "../services/tourState";

/**
 * Wait `n` animation frames. requestAnimationFrame pauses in a hidden tab, so each frame also has a
 * timeout fallback and the tour can never hang waiting for one.
 */
const frames = (n: number) =>
  new Promise<void>((resolve) => {
    const tick = (k: number) => {
      if (k <= 0) return resolve();
      let done = false;
      const go = () => {
        if (done) return;
        done = true;
        tick(k - 1);
      };
      requestAnimationFrame(go);
      setTimeout(go, 50);
    };
    tick(n);
  });

function deepActive(): HTMLElement | null {
  let el: Element | null = document.activeElement;
  while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
  return el instanceof HTMLElement ? el : null;
}

/** Rendered, not hidden, and at least partly on screen. */
function usable(node: TreeNode): boolean {
  const el = node as unknown as Element;
  if (typeof el.getBoundingClientRect !== "function") return false;
  if (el.checkVisibility && !el.checkVisibility()) return false;
  const r = el.getBoundingClientRect();
  if (r.width < 1 || r.height < 1) return false;
  const vw = document.documentElement.clientWidth;
  return r.bottom > 0 && r.right > 0 && r.top < window.innerHeight && r.left < vw;
}

export class MpTour extends MpElement {
  static override properties = {
    ...MpElement.properties,
    active: { state: true },
    idx: { state: true },
    spot: { state: true },
    place: { state: true },
  };
  declare active: boolean;
  declare idx: number;
  declare spot: Rect | null;
  declare place: Placement | null;

  private steps: TourStep[] = [];
  private target: Element | null = null;
  private returnTo: HTMLElement | null = null;
  private restorePanel: string | null = null;
  private raf = 0;
  private misses = 0;
  private last = "";
  /** Bumped by every navigation so a slow step can tell it was overtaken. */
  private nav = 0;
  /** True while a step is being resolved (its action running); Next, Back and Enter are ignored. */
  private busy = false;

  constructor() {
    super();
    this.active = false;
    this.idx = 0;
    this.spot = null;
    this.place = null;
  }

  protected override watches(): boolean {
    return false;
  }

  private get app(): MpApp | null {
    return document.querySelector<MpApp>("mp-app");
  }

  override connectedCallback(): void {
    super.connectedCallback();
    window.addEventListener(START_TOUR_EVENT, this.onStart);
  }
  override disconnectedCallback(): void {
    super.disconnectedCallback();
    window.removeEventListener(START_TOUR_EVENT, this.onStart);
    this.detach();
  }

  private onStart = () => void this.start();

  /** Begin the tour from the first step that can be shown. */
  async start(): Promise<void> {
    const cfg = this.ctx.config;
    if (this.active || !cfg.tour) return;
    const modules = cfg.app.modules;
    this.steps = planSteps(cfg.tour.steps, {
      moduleOn: (m) => modules[m] !== false,
      panelExists: (id) => listPanels(modules).some((p) => p.id === id),
      targetUsable: (s) => resolveStep(document, s, usable) !== null,
    });
    if (!this.steps.length) return;
    this.returnTo = deepActive();
    this.restorePanel = this.app?.open ?? null;
    markTourSeen();
    this.active = true;
    window.addEventListener("keydown", this.onKey, true);
    window.addEventListener("resize", this.measure);
    window.addEventListener("scroll", this.measure, true);
    this.raf = requestAnimationFrame(this.loop);
    await this.goTo(0, 1);
  }

  private detach(): void {
    cancelAnimationFrame(this.raf);
    window.removeEventListener("keydown", this.onKey, true);
    window.removeEventListener("resize", this.measure);
    window.removeEventListener("scroll", this.measure, true);
  }

  /** End the tour, put the drawer back as it was and return focus to where it came from. */
  async end(): Promise<void> {
    if (!this.active) return;
    this.nav++;
    this.detach();
    this.active = false;
    this.target = null;
    this.spot = null;
    this.place = null;
    const app = this.app;
    if (app && app.open !== this.restorePanel) await app.openPanel(this.restorePanel, false);
    await frames(1);
    const back = this.returnTo?.isConnected ? this.returnTo : null;
    (back ?? app?.renderRoot.querySelector<HTMLElement>('[data-panel="help"]'))?.focus();
    this.returnTo = null;
  }

  private async runAction(step: TourStep): Promise<void> {
    const app = this.app;
    if (!app || !step.action) return;
    if (step.action.openPanel !== undefined) await app.openPanel(step.action.openPanel, false);
    else if (step.action.closePanel && app.open) await app.openPanel(null);
    await frames(2);
    if (step.action.click && !resolveStep(document, step, usable)) {
      (resolveTarget(document, step.action.click, usable) as HTMLElement | null)?.click();
      await frames(2);
    }
  }

  /** Show step `i`, skipping (and dropping) steps whose target cannot be found, in direction `dir`. */
  private async goTo(i: number, dir: 1 | -1): Promise<void> {
    this.busy = true;
    try {
      await this.resolveFrom(i, dir);
    } finally {
      this.busy = false;
    }
  }

  private async resolveFrom(i: number, dir: 1 | -1): Promise<void> {
    const mine = ++this.nav;
    let k = i;
    while (k >= 0 && k < this.steps.length) {
      const step = this.steps[k] as TourStep;
      await this.runAction(step);
      let el: TreeNode | null = null;
      // A panel's contents can arrive a frame or two after it opens.
      for (let tries = step.action ? 6 : 1; tries > 0 && !el; tries--) {
        el = resolveStep(document, step, usable);
        if (!el && tries > 1) await frames(3);
      }
      if (mine !== this.nav) return;
      if (el) {
        this.idx = k;
        this.target = el as unknown as Element;
        this.misses = 0;
        this.target.scrollIntoView({ block: "nearest", inline: "nearest" });
        this.last = "";
        this.measure();
        await this.updateComplete;
        this.measure();
        this.focusNext();
        return;
      }
      this.steps.splice(k, 1);
      if (dir < 0) k--;
    }
    if (dir < 0 && this.steps.length) return this.resolveFrom(0, 1);
    await this.end();
  }

  private focusNext(): void {
    this.renderRoot.querySelector<HTMLElement>("button.next")?.focus();
  }

  private next = () => {
    if (this.busy) return;
    if (this.idx >= this.steps.length - 1) void this.end();
    else void this.goTo(this.idx + 1, 1);
  };
  private back = () => {
    if (!this.busy && this.idx > 0) void this.goTo(this.idx - 1, -1);
  };

  private onKey = (e: KeyboardEvent) => {
    // A step's action can move focus to the shell (closing a panel focuses its rail button). Until the
    // step is resolved and focus is back on Next, an Enter or Space must not activate whatever has it.
    if (this.busy && (e.key === "Enter" || e.key === " ")) {
      e.preventDefault();
      e.stopImmediatePropagation();
      return;
    }
    if (e.key !== "Escape") return;
    e.preventDefault();
    e.stopImmediatePropagation(); // the shell must not also close its drawer
    void this.end();
  };

  /** Recompute the spotlight and popover position from the target's current box. */
  private measure = () => {
    if (!this.active || !this.target) return;
    const b = this.target.getBoundingClientRect();
    const vp = { w: document.documentElement.clientWidth, h: window.innerHeight };
    const pop = this.renderRoot.querySelector<HTMLElement>(".pop");
    const size = { w: pop?.offsetWidth ?? 320, h: pop?.offsetHeight ?? 160 };
    const key = [b.x, b.y, b.width, b.height, vp.w, vp.h, size.w, size.h].map(Math.round).join(",");
    if (key === this.last) return;
    this.last = key;
    const r = { x: b.x, y: b.y, w: b.width, h: b.height };
    this.spot = spotRect(r, vp);
    this.place = placePopover(r, size, vp);
  };

  /** Follows the target every frame (drawers slide, bars collapse); skips it if it goes away. */
  private loop = () => {
    if (!this.active) return;
    const t = this.target;
    if (t && (!t.isConnected || !usable(t as unknown as TreeNode))) {
      const step = this.steps[this.idx];
      const el = step ? resolveStep(document, step, usable) : null;
      if (el) {
        this.target = el as unknown as Element;
        this.misses = 0;
      } else if (++this.misses > 20) {
        this.misses = 0;
        this.steps.splice(this.idx, 1);
        this.target = null;
        void this.goTo(Math.min(this.idx, this.steps.length), 1);
      }
    } else {
      this.measure();
    }
    this.raf = requestAnimationFrame(this.loop);
  };

  override render() {
    if (!this.active) return nothing;
    const step = this.steps[this.idx];
    if (!step) return nothing;
    const n = this.steps.length;
    const last = this.idx >= n - 1;
    const s = this.spot;
    const p = this.place;
    return html`
      ${
        s
          ? html`<div
              class="spot"
              style=${`left:${s.x}px;top:${s.y}px;width:${s.w}px;height:${s.h}px`}
              aria-hidden="true"
            ></div>`
          : nothing
      }
      <div
        class="pop"
        role="dialog"
        aria-labelledby="tour-title"
        data-side=${p?.side ?? ""}
        style=${p ? `left:${p.x}px;top:${p.y}px` : "visibility:hidden"}
      >
        <h2 id="tour-title">${step.title}</h2>
        <p>${step.text}</p>
        <div class="foot">
          <span class="count">${this.idx + 1} of ${n}</span>
          <span class="btns">
            ${last ? nothing : html`<button class="btn skip" @click=${() => void this.end()}>Skip tour</button>`}
            <button class="btn back" ?disabled=${this.idx === 0} @click=${this.back}>Back</button>
            <button class="btn primary next" @click=${this.next}>${last ? "Done" : "Next"}</button>
          </span>
        </div>
        <div class="visually-hidden" aria-live="polite">
          Step ${this.idx + 1} of ${n}: ${step.title}. ${step.text}
        </div>
      </div>
    `;
  }

  static override styles = [
    ...MpElement.styles,
    css`
      :host {
        position: fixed;
        inset: 0;
        z-index: 60;
        pointer-events: none;
      }
      .spot {
        position: fixed;
        border-radius: 8px;
        box-shadow:
          0 0 0 3px var(--mp-focus),
          0 0 0 100vmax rgb(0 0 0 / 0.42);
        pointer-events: none;
      }
      .pop {
        position: fixed;
        inline-size: min(340px, calc(100vw - 16px));
        box-sizing: border-box;
        padding: 12px 14px;
        background: var(--mp-bg);
        color: var(--mp-fg);
        border: 1px solid var(--mp-border);
        border-radius: 12px;
        box-shadow: var(--mp-shadow);
        pointer-events: auto;
      }
      h2 {
        margin: 0 0 4px;
        font-size: 15px;
      }
      p {
        margin: 0 0 10px;
        line-height: 1.45;
      }
      .foot {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        flex-wrap: wrap;
      }
      .count {
        color: var(--mp-fg-muted);
        font-variant-numeric: tabular-nums;
      }
      .btns {
        display: flex;
        gap: 6px;
        flex-wrap: wrap;
        justify-content: flex-end;
      }
      .btn:disabled {
        opacity: 0.5;
        cursor: default;
      }
      @media (prefers-reduced-motion: no-preference) {
        .spot,
        .pop {
          transition:
            left 0.15s ease,
            top 0.15s ease,
            width 0.15s ease,
            height 0.15s ease;
        }
      }
    `,
  ];
}

customElements.define("mp-tour", MpTour);
