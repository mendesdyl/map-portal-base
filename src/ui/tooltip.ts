// One shared tooltip for short labels that have a longer meaning (units: "m" → "meters").
// Any element with a `data-tip` attribute gets it, in any shadow root: a single set of listeners on
// `document` finds the target through `composedPath()`. The bubble is one element appended to
// <body> and positioned `fixed`, so no shadow root, drawer scroller or window can clip it.
//   mouse (tracked on pointermove): after TIP_DELAY_MS of hover; keyboard: on focus (focus-visible); touch: a tap shows it for
//   TIP_TOUCH_MS; Esc hides it. Colours come from the theme tokens (inverted surface, AA both themes).
import { html, css, nothing, type TemplateResult } from "lit";
import type { Config } from "../core/types";
import { formatUnits, unitFullName } from "./tools/paletteBar";

export const TIP_DELAY_MS = 400;
export const TIP_TOUCH_MS = 3000;
const TIP_ID = "mp-unit-tip";
const GAP = 6;
const EDGE = 8;

let bubble: HTMLElement | null = null;
let installed = false;
let current: HTMLElement | null = null;
let timer = 0;

function tipTarget(e: Event): HTMLElement | null {
  for (const n of e.composedPath()) if (n instanceof HTMLElement && n.dataset["tip"]) return n;
  return null;
}

function ensureBubble(): HTMLElement {
  if (bubble) return bubble;
  const el = document.createElement("div");
  el.id = TIP_ID;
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
  document.body.append(el);
  bubble = el;
  return el;
}

function place(target: HTMLElement, el: HTMLElement): void {
  const r = target.getBoundingClientRect();
  const w = el.offsetWidth;
  const h = el.offsetHeight;
  const vw = document.documentElement.clientWidth;
  const vh = document.documentElement.clientHeight;
  const below = r.bottom + GAP + h <= vh - EDGE;
  const top = below ? r.bottom + GAP : Math.max(EDGE, r.top - GAP - h);
  const left = Math.min(Math.max(EDGE, r.left + r.width / 2 - w / 2), Math.max(EDGE, vw - w - EDGE));
  el.style.insetBlockStart = `${Math.round(top)}px`;
  el.style.insetInlineStart = `${Math.round(left)}px`;
}

export function hideTip(): void {
  window.clearTimeout(timer);
  if (current?.getRootNode() === document) current.removeAttribute("aria-describedby");
  current = null;
  if (!bubble) return;
  bubble.style.visibility = "hidden";
  bubble.style.opacity = "0";
}

function show(target: HTMLElement, autoHideMs = 0): void {
  window.clearTimeout(timer);
  const text = target.dataset["tip"];
  if (!text || !target.isConnected) return hideTip();
  const el = ensureBubble();
  current = target;
  el.textContent = text;
  el.style.visibility = "visible";
  place(target, el);
  const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  el.style.transition = reduce ? "none" : "opacity 0.12s";
  el.style.opacity = "1";
  // aria-describedby cannot cross a shadow root; targets inside one carry the name as hidden text.
  if (target.getRootNode() === document) target.setAttribute("aria-describedby", TIP_ID);
  if (autoHideMs) timer = window.setTimeout(hideTip, autoHideMs);
}

function showSoon(target: HTMLElement): void {
  hideTip();
  current = target;
  timer = window.setTimeout(() => show(target), TIP_DELAY_MS);
}

/** Install the document listeners once; safe to call from every component. */
export function installTips(): void {
  if (installed || typeof document === "undefined") return;
  installed = true;
  document.addEventListener("pointermove", (e) => {
    if (e.pointerType !== "mouse" && e.pointerType !== "pen") return;
    const t = tipTarget(e);
    if (t === current) return;
    if (t) showSoon(t);
    else hideTip();
  });
  document.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "mouse" || e.pointerType === "pen") hideTip();
  });
  document.addEventListener("pointerup", (e) => {
    if (e.pointerType !== "touch") return;
    const t = tipTarget(e);
    if (t) show(t, TIP_TOUCH_MS);
    else hideTip();
  });
  document.addEventListener("focusin", (e) => {
    const t = tipTarget(e);
    if (t && t.matches(":focus-visible")) show(t);
  });
  document.addEventListener("focusout", (e) => {
    if (tipTarget(e)) hideTip();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && current) hideTip();
  });
  window.addEventListener("scroll", () => hideTip(), true);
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
  installTips();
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
