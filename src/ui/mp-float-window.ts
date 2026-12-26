// A generic movable, resizable, non-modal window (role="dialog"). Used by the
// palette editor. Size and first position come from app.json `ui.windows.<id>` (the `spec` property).
//   - Drag by the title bar (pointer events: mouse, touch, pen). Arrow keys on the title move it
//     (Shift = bigger steps); Alt + arrows resize it. Esc closes. It stays inside the viewport.
//   - The grip in the bottom-right corner resizes with the pointer, down to the spec's minimum.
//   - Clicking anywhere in the window brings it to the front. Position and size are remembered per
//     window id in sessionStorage.
//   - In a narrow portal (theme/size.ts) it is a bottom sheet of `spec.phoneHeight`; no dragging.
//   - `spec.anchor: "drawer"` docks it beside the open drawer (same top, width and height, `spec.gap` px to
//     its right; over the drawer on phones). Every open and retarget (`redock()`) docks again, a stored
//     position is never used, and while the user has not moved it it follows the drawer's size.
// Content goes in the default slot. A `close` event (cancelable) fires when the user closes it; if nothing
// calls preventDefault() the window removes itself and focus returns to `trigger`.
import { LitElement, css, html } from "lit";
import type { WindowSpec } from "../core/ui";
import { DEFAULT_WINDOW } from "../core/ui";
import type { Frame } from "../services/scope";
import type { AppContext } from "./context";
import { icon } from "./icons";
import { NARROW_PX } from "./theme/size";
import {
  arrowDelta,
  clampRect,
  dockRect,
  initialRect,
  moveBy,
  parseStoredRect,
  resizeBy,
  type Rect,
} from "./floatMath";
import { sharedStyles } from "./styles";

const KEY = (id: string) => `mp.window.${id}`;
/** On the host element of every window, so that windows can stack among themselves. */
const WINDOW_MARK = "mpWindow";
const BASE_Z = 40;

type Gesture = { kind: "move" | "resize"; px: number; py: number; start: Rect };

export class MpFloatWindow extends LitElement {
  static override properties = {
    ctx: { attribute: false },
    windowId: { attribute: "window-id" },
    heading: {},
    closeLabel: { attribute: "close-label" },
    spec: { attribute: false },
    trigger: { attribute: false },
    rect: { state: true },
    phone: { state: true },
    dragging: { state: true },
    docked: { state: true },
  };
  /** The portal the window belongs to. A window without one uses the whole browser window. */
  declare ctx: AppContext | undefined;
  declare windowId: string;
  declare heading: string;
  declare closeLabel: string;
  declare spec: WindowSpec;
  declare trigger: HTMLElement | null;
  declare rect: Rect | null;
  declare phone: boolean;
  declare dragging: boolean;
  /** The rect came from docking beside the drawer (so on phones it is the drawer's own box). */
  declare docked: boolean;
  /** The user dragged, resized or key-moved it since it was docked: stop following the drawer. */
  private moved = false;
  private drawerObserver: ResizeObserver | null = null;
  private observed: Element | null = null;
  private gesture: Gesture | null = null;
  private readonly resize = new ResizeObserver(() => this.onResize());
  private uid = Math.random().toString(36).slice(2, 8);

  constructor() {
    super();
    this.windowId = "window";
    this.heading = "";
    this.closeLabel = "Close window";
    this.spec = DEFAULT_WINDOW;
    this.trigger = null;
    this.rect = null;
    this.phone = false;
    this.dragging = false;
    this.docked = false;
  }

  static override styles = [
    ...sharedStyles,
    css`
      :host {
        position: fixed;
        inset: 0;
        pointer-events: none;
        z-index: 40;
      }
      :host([hidden]) {
        display: none;
      }
      .win {
        pointer-events: auto;
        position: fixed;
        box-sizing: border-box;
        display: flex;
        flex-direction: column;
        border-radius: var(--mp-r-card);
      }
      .win.sheet {
        inset: auto 0 0 0;
        inline-size: auto;
        block-size: var(--sheet-h);
        max-block-size: 92cqh;
        border-end-start-radius: 0;
        border-end-end-radius: 0;
        animation: mp-sheet-in calc(140ms * var(--mp-motion)) ease-out;
      }
      .bar {
        display: flex;
        align-items: center;
        gap: 4px;
        padding: 7px 8px 4px 14px;
        cursor: grab;
        touch-action: none;
        user-select: none;
        flex: none;
      }
      .sheet .bar,
      .fixed .bar {
        cursor: default;
      }
      .dragging .bar {
        cursor: grabbing;
      }
      .title {
        flex: 1;
        min-inline-size: 0;
        margin: 0;
        padding: 6px 4px;
        font-size: 16px;
        font-weight: 700;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .content {
        flex: 1 1 auto;
        min-block-size: 0;
        overflow: auto;
        overscroll-behavior: contain;
        display: flex;
        flex-direction: column;
        border-end-start-radius: var(--mp-r-card);
        border-end-end-radius: var(--mp-r-card);
      }
      /* Content keeps its natural height and the window scrolls; content that should fill (an iframe) sets its own flex. */
      ::slotted(*) {
        flex: 1 0 auto;
      }
      .grip {
        position: absolute;
        inset-block-end: 4px;
        inset-inline-end: 4px;
        inline-size: 18px;
        block-size: 18px;
        cursor: nwse-resize;
        touch-action: none;
        background: linear-gradient(
          135deg,
          transparent 0 55%,
          var(--mp-fg-muted) 55% 60%,
          transparent 60% 72%,
          var(--mp-fg-muted) 72% 77%,
          transparent 77%
        );
      }
      .sheet .grip,
      .fixed .grip {
        display: none;
      }
      @media (pointer: coarse) {
        .bar .icon-btn {
          min-inline-size: 44px;
          min-block-size: 44px;
        }
      }
      @keyframes mp-sheet-in {
        from {
          transform: translateY(24px);
        }
      }
    `,
  ];

  override connectedCallback(): void {
    super.connectedCallback();
    this.resize.observe(this.ctx?.scope.root ?? document.documentElement);
    this.addEventListener("pointerdown", this.raise, true);
    this.raise();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.resize.disconnect();
    this.drawerObserver?.disconnect();
    this.drawerObserver = null;
    this.observed = null;
    this.removeEventListener("pointerdown", this.raise, true);
  }

  protected override willUpdate(): void {
    if (this.rect) return;
    this.phone = this.vp.width <= NARROW_PX;
    this.rect = this.place();
  }

  private get vp() {
    const f = this.frame;
    return { width: f.width, height: f.height };
  }

  private get frame(): Frame {
    return (
      this.ctx?.scope.frame() ?? { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight }
    );
  }

  private get memory(): Pick<Storage, "getItem" | "setItem"> | null {
    return this.ctx ? this.ctx.storage.session : window.sessionStorage;
  }

  private get docksToDrawer(): boolean {
    return this.spec.anchor === "drawer";
  }

  private dockedRect(): Rect | null {
    const el = this.ctx?.shell.drawerElement();
    if (!el) return null;
    this.watchDrawer(el);
    const b = el.getBoundingClientRect();
    const f = this.frame;
    return dockRect(
      { x: b.left - f.left, y: b.top - f.top, width: b.width, height: b.height },
      this.spec.gap,
      this.vp,
      this.spec,
      this.phone,
    );
  }

  private watchDrawer(el: Element): void {
    if (this.observed === el || typeof ResizeObserver === "undefined") return;
    this.drawerObserver?.disconnect();
    this.drawerObserver ??= new ResizeObserver(() => {
      if (!this.moved) this.redock();
    });
    this.observed = el;
    this.drawerObserver.observe(el);
  }

  /**
   * Dock beside the drawer again (a no-op for windows that do not anchor to it, or when no drawer is open):
   * called on every open and retarget, and it forgets that the user moved the window.
   */
  redock(): void {
    if (!this.docksToDrawer) return;
    const r = this.dockedRect();
    if (!r) return;
    this.moved = false;
    this.docked = true;
    this.rect = r;
  }

  private place(): Rect {
    if (this.docksToDrawer) {
      const r = this.dockedRect();
      if (r) {
        this.docked = true;
        return r;
      }
      return initialRect(this.spec, this.vp);
    }
    const stored = parseStoredRect(this.memory?.getItem(KEY(this.windowId)) ?? null);
    return stored ? clampRect(stored, this.vp, this.spec) : initialRect(this.spec, this.vp);
  }

  private remember(): void {
    if (this.rect && !this.docksToDrawer) this.memory?.setItem(KEY(this.windowId), JSON.stringify(this.rect));
  }

  private onResize(): void {
    if (!this.rect) return;
    const was = this.phone;
    this.phone = this.vp.width <= NARROW_PX;
    this.rect = clampRect(this.rect, this.vp, this.spec);
    // The drawer re-lays out with the portal: dock to where it ended up.
    if (this.docksToDrawer && (!this.moved || was !== this.phone)) requestAnimationFrame(() => this.redock());
  }

  /** The outermost host, so stacking order works across the windows' shadow roots. */
  private outer(): HTMLElement {
    let root = this.getRootNode();
    let el: HTMLElement = root instanceof ShadowRoot ? (root.host as HTMLElement) : this;
    for (root = el.getRootNode(); root instanceof ShadowRoot; root = el.getRootNode())
      el = root.host as HTMLElement;
    return el;
  }

  /** Above the other windows beside it (those of the same portal). */
  private raise = () => {
    const o = this.outer();
    o.dataset[WINDOW_MARK] = "";
    const others = [...(o.parentElement?.children ?? [])].filter(
      (el): el is HTMLElement => el !== o && el instanceof HTMLElement && WINDOW_MARK in el.dataset,
    );
    const top = Math.max(BASE_Z, ...others.map((el) => Number(el.style.zIndex)));
    if (Number(o.style.zIndex) <= top) o.style.zIndex = String(top + 1);
  };

  /** Move focus into the window: the first control in the content, else the title bar. */
  focusFirst(): void {
    const inner = this.querySelector<HTMLElement>(
      "input:not([disabled]), select:not([disabled]), button:not([disabled]), textarea:not([disabled])",
    );
    (inner ?? this.renderRoot.querySelector<HTMLElement>(".title"))?.focus();
  }

  /** Focus the title bar (the drag handle). */
  focusTitle(): void {
    this.renderRoot.querySelector<HTMLElement>(".title")?.focus();
  }

  close(): void {
    const t = this.trigger;
    const notHandled = this.dispatchEvent(new CustomEvent("close", { cancelable: true }));
    if (!notHandled) return;
    this.remove();
    if (t?.isConnected) t.focus();
  }

  // ---------- pointer ----------

  private begin(e: PointerEvent, kind: Gesture["kind"]) {
    if (this.phone || e.button !== 0 || !this.rect) return;
    if (kind === "move" && (e.target as HTMLElement).closest("button")) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    this.moved = true;
    this.gesture = { kind, px: e.clientX, py: e.clientY, start: this.rect };
    this.dragging = true;
    e.preventDefault();
  }

  private onPointerMove = (e: PointerEvent) => {
    const g = this.gesture;
    if (!g) return;
    const dx = e.clientX - g.px;
    const dy = e.clientY - g.py;
    this.rect =
      g.kind === "move"
        ? moveBy(g.start, dx, dy, this.vp, this.spec)
        : resizeBy(g.start, dx, dy, this.vp, this.spec);
  };

  private onPointerUp = () => {
    if (!this.gesture) return;
    this.gesture = null;
    this.dragging = false;
    this.remember();
  };

  // ---------- keyboard ----------

  private onTitleKey(e: KeyboardEvent) {
    if (this.phone || !this.rect) return;
    const d = arrowDelta(e.key, e.shiftKey);
    if (!d) return;
    e.preventDefault();
    this.moved = true;
    this.rect = e.altKey
      ? resizeBy(this.rect, d[0], d[1], this.vp, this.spec)
      : moveBy(this.rect, d[0], d[1], this.vp, this.spec);
    this.remember();
  }

  private onKey(e: KeyboardEvent) {
    if (e.key !== "Escape" || e.defaultPrevented) return;
    e.stopPropagation();
    e.preventDefault();
    this.close();
  }

  override render() {
    const r = this.rect;
    const titleId = `title-${this.uid}`;
    const fixed = this.phone && this.docked && r !== null;
    const style =
      this.phone && !fixed
        ? `--sheet-h:${this.spec.phoneHeight}`
        : r
          ? `left:${r.x}px;top:${r.y}px;width:${r.width}px;height:${r.height}px`
          : "";
    return html`
      <div
        class="win glass ${this.phone && !fixed ? "sheet" : ""} ${fixed ? "fixed" : ""} ${this.dragging ? "dragging" : ""}"
        role="dialog"
        aria-labelledby=${titleId}
        data-window=${this.windowId}
        style=${style}
        @keydown=${(e: KeyboardEvent) => this.onKey(e)}
      >
        <div
          class="bar"
          @pointerdown=${(e: PointerEvent) => this.begin(e, "move")}
          @pointermove=${this.onPointerMove}
          @pointerup=${this.onPointerUp}
          @pointercancel=${this.onPointerUp}
        >
          <h3
            class="title"
            id=${titleId}
            tabindex="0"
            title=${this.heading}
            aria-describedby="hint-${this.uid}"
            @keydown=${(e: KeyboardEvent) => this.onTitleKey(e)}
          >
            ${this.heading}
          </h3>
          <span id="hint-${this.uid}" class="visually-hidden"
            >${
              this.phone
                ? "Press Escape to close."
                : "Arrow keys move the window, Shift for bigger steps, Alt with arrows resizes it. Escape closes."
            }</span
          >
          <button
            class="icon-btn"
            aria-label=${this.closeLabel}
            title="Close (Esc)"
            @click=${() => this.close()}
          >
            ${icon("close")}
          </button>
        </div>
        <div class="content"><slot></slot></div>
        <div
          class="grip"
          aria-hidden="true"
          @pointerdown=${(e: PointerEvent) => this.begin(e, "resize")}
          @pointermove=${this.onPointerMove}
          @pointerup=${this.onPointerUp}
          @pointercancel=${this.onPointerUp}
        ></div>
      </div>
    `;
  }
}

customElements.define("mp-float-window", MpFloatWindow);
