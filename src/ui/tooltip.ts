// One tooltip per portal for short labels that have a longer meaning (units: "m" → "meters").
// Any element with a `data-tip` attribute gets it, in any shadow root: a single set of listeners on the
// portal's element finds the target through `composedPath()`. The bubble is one element in the portal,
// positioned `fixed`, so no shadow root, drawer scroller or window can clip it.
//   mouse (tracked on pointermove): after TIP_DELAY_MS of hover; keyboard: on focus (focus-visible); touch: a tap shows it for
//   TIP_TOUCH_MS; Esc hides it. Colours come from the theme tokens (inverted surface, AA both themes).
import { html, css, nothing, type TemplateResult } from "lit";
import type { Config } from "../core/types";
import type { Scope } from "../services/scope";
import { formatUnits, unitFullName } from "./tools/paletteBar";

export const TIP_DELAY_MS = 400;
export const TIP_TOUCH_MS = 3000;
const GAP = 6;
const EDGE = 8;

function tipTarget(e: Event): HTMLElement | null {
  for (const n of e.composedPath()) if (n instanceof HTMLElement && n.dataset["tip"]) return n;
  return null;
}

function createBubble(id: string): HTMLElement {
  const el = document.createElement("div");
  el.id = id;
  el.setAttribute("role", "tooltip");
  el.style.cssText = [
    "position:fixed",
    "z-index:2000",
    "inset:0 auto auto 0",
    "max-inline-size:min(320px,calc(100vw - 16px))",
    "padding:5px 9px",
    "border-radius:6px",
    "font:12px/1.35 var(--mp-font, system-ui, sans-serif)",
    "background:var(--mp-fg)",
    "color:var(--mp-bg)",
    "box-shadow:var(--mp-shadow)",
    "pointer-events:none",
    "visibility:hidden",
    "opacity:0",
    "overflow-wrap:anywhere",
  ].join(";");
  return el;
}

/** Shows the tooltips of one portal until its signal aborts. `id` is the bubble's element id. */
export function startTips({ root, signal, frame }: Scope, id: string): void {
  let bubble: HTMLElement | null = null;
  let current: HTMLElement | null = null;
  let timer = 0;

  const place = (target: HTMLElement, el: HTMLElement) => {
    const f = frame();
    const r = target.getBoundingClientRect();
    const [rTop, rBottom] = [r.top - f.top, r.bottom - f.top];
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const below = rBottom + GAP + h <= f.height - EDGE;
    const top = below ? rBottom + GAP : Math.max(EDGE, rTop - GAP - h);
    const middle = r.left - f.left + r.width / 2;
    const left = Math.min(Math.max(EDGE, middle - w / 2), Math.max(EDGE, f.width - w - EDGE));
    el.style.insetBlockStart = `${Math.round(top)}px`;
    el.style.insetInlineStart = `${Math.round(left)}px`;
  };

  const hide = () => {
    window.clearTimeout(timer);
    if (current?.getRootNode() === document) current.removeAttribute("aria-describedby");
    current = null;
    if (!bubble) return;
    bubble.style.visibility = "hidden";
    bubble.style.opacity = "0";
  };

  const show = (target: HTMLElement, autoHideMs = 0) => {
    window.clearTimeout(timer);
    const text = target.dataset["tip"];
    if (!text || !target.isConnected) return hide();
    if (!bubble) root.append((bubble = createBubble(id)));
    current = target;
    bubble.textContent = text;
    bubble.style.visibility = "visible";
    place(target, bubble);
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    bubble.style.transition = reduce ? "none" : "opacity 0.12s";
    bubble.style.opacity = "1";
    // aria-describedby cannot cross a shadow root; targets inside one carry the name as hidden text.
    if (target.getRootNode() === document) target.setAttribute("aria-describedby", id);
    if (autoHideMs) timer = window.setTimeout(hide, autoHideMs);
  };

  const showSoon = (target: HTMLElement) => {
    hide();
    current = target;
    timer = window.setTimeout(() => show(target), TIP_DELAY_MS);
  };

  const mouse = (e: PointerEvent) => e.pointerType === "mouse" || e.pointerType === "pen";
  const on = <K extends keyof HTMLElementEventMap>(type: K, fn: (e: HTMLElementEventMap[K]) => void) =>
    root.addEventListener(type, fn, { signal });
  on("pointermove", (e) => {
    if (!mouse(e)) return;
    const t = tipTarget(e);
    if (t === current) return;
    if (t) showSoon(t);
    else hide();
  });
  on("pointerleave", (e) => {
    if (mouse(e)) hide();
  });
  on("pointerdown", (e) => {
    if (mouse(e)) hide();
  });
  on("pointerup", (e) => {
    if (e.pointerType !== "touch") return;
    const t = tipTarget(e);
    if (t) show(t, TIP_TOUCH_MS);
    else hide();
  });
  on("focusin", (e) => {
    const t = tipTarget(e);
    if (t && t.matches(":focus-visible")) show(t);
  });
  on("focusout", (e) => {
    if (tipTarget(e)) hide();
  });
  // Esc works wherever the focus is: a tooltip under the mouse can cover what someone wants to read.
  document.addEventListener("keydown", (e) => e.key === "Escape" && current && hide(), { signal });
  window.addEventListener("scroll", hide, { capture: true, signal });
  signal.addEventListener("abort", hide, { once: true });
}

export interface UnitsOptions {
  /** Make the units a tab stop so keyboard users can reveal the tooltip. */
  focusable?: boolean;
  /** Add the full name as visually hidden text (leave off inside aria-hidden or already-named content). */
  hiddenName?: boolean;
}

/**
 * The short units text with a subtle dotted underline and a tooltip carrying the full name. No
 * underline and no tooltip when the glossary has no name or the short text already is the name.
 * Style it with `unitStyles` in the component's styles.
 */
export function renderUnits(
  config: Pick<Config, "units">,
  raw: string | undefined,
  opts: UnitsOptions = {},
): TemplateResult | typeof nothing {
  return unitLabel(formatUnits(raw), unitFullName(config.units, raw), opts);
}

/** Same, when the short text and the full name are already known (a palette bar model). */
export function unitLabel(
  short: string,
  name: string | undefined,
  opts: UnitsOptions = {},
): TemplateResult | typeof nothing {
  if (!short) return nothing;
  if (!name) return html`${short}`;
  return html`<span class="unit" data-tip=${name} tabindex=${opts.focusable ? "0" : nothing}
    >${short}${opts.hiddenName ? html`<span class="visually-hidden"> (${name})</span>` : nothing}</span
  >`;
}

/** For the shadow-root styles of every component that calls `renderUnits`. */
export const unitStyles = css`
  .unit {
    text-decoration: underline dotted;
    text-decoration-thickness: 1px;
    text-underline-offset: 2px;
    cursor: help;
  }
`;
