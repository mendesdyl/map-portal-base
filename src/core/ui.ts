// Shell defaults from app.json `ui`, with fallbacks for configs that omit it. No DOM here.
import type { AppConfig, ThemeMode, WindowConfig } from "./types";

export interface UiSettings {
  /** Drawer panel id open on load, or null for none. */
  defaultPanel: string | null;
  theme: ThemeMode;
  /** Number of day buttons in the date bar's rolling strip: odd, 3 to 15. */
  dateStripDays: number;
  /** Fraction (0.3 to 1) of the viewport width, from the left edge, that drawer panels and their menus may cover. */
  maxPanelFraction: number;
  /** Fraction (0.3 to 1) of the viewport height the left drawer may take on desktop. */
  maxPanelHeightFraction: number;
  /** The legend loads collapsed to its toggle bar (phones always do). */
  legendStartCollapsed: boolean;
  /** The "On the map" section of the Layers panel loads expanded (the user's choice is remembered after that). */
  activeLayersStartExpanded: boolean;
  /** Fraction (0.2 to 1) of the drawer's maximum height the expanded "On the map" list may take. */
  activeLayersMaxHeightFraction: number;
  /** Viewports shorter than this many px (CSS) retract the date bar to its pill; 0 turns the rule off. */
  dateBarCollapseHeight: number;
  /** Every window named in `ui.windows`, resolved; use resolveWindow() for any id. */
  windows: Record<string, WindowSpec>;
}

/** A movable window's resolved size and placement. Sizes are CSS px. */
export interface WindowSpec {
  width: number;
  height: number;
  minWidth: number;
  minHeight: number;
  phoneHeight: string;
  /** "drawer" docks the window beside the open drawer, matching its size (see floatMath.dockRect). */
  anchor: "left" | "center" | "right" | "drawer";
  /** Space in px between the drawer and a docked window. */
  gap: number;
  /** Explicit first position, or null to use the anchor. */
  x: number | null;
  y: number | null;
}

export const DEFAULT_WINDOW: Readonly<WindowSpec> = {
  width: 560,
  height: 480,
  minWidth: 320,
  minHeight: 240,
  phoneHeight: "60vh",
  anchor: "right",
  gap: 10,
  x: null,
  y: null,
};

const posNum = (v: unknown, fallback: number): number =>
  typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.round(v) : fallback;
const coord = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) ? Math.round(v) : null;

/** A window's size and placement with defaults for anything missing or invalid. Min sizes never exceed the size. */
export function normaliseWindow(c: WindowConfig | undefined): WindowSpec {
  const d = DEFAULT_WINDOW;
  const minWidth = posNum(c?.minWidth, d.minWidth);
  const minHeight = posNum(c?.minHeight, d.minHeight);
  const phone = c?.phoneHeight;
  return {
    width: Math.max(minWidth, posNum(c?.width, d.width)),
    height: Math.max(minHeight, posNum(c?.height, d.height)),
    minWidth,
    minHeight,
    phoneHeight:
      typeof phone === "string" && /^\d+(\.\d+)?(vh|dvh|svh|px|%)$/.test(phone.trim())
        ? phone.trim()
        : d.phoneHeight,
    anchor:
      c?.anchor === "left" || c?.anchor === "center" || c?.anchor === "right" || c?.anchor === "drawer"
        ? c.anchor
        : d.anchor,
    gap: typeof c?.gap === "number" && Number.isFinite(c.gap) && c.gap >= 0 ? Math.round(c.gap) : d.gap,
    x: coord(c?.x),
    y: coord(c?.y),
  };
}

/** The spec for window `id` (defaults when app.json does not name it). */
export function resolveWindow(app: Pick<AppConfig, "ui">, id: string): WindowSpec {
  return normaliseWindow(app.ui?.windows?.[id]);
}

export const DEFAULT_STRIP_DAYS = 5;
export const MIN_STRIP_DAYS = 3;
export const MAX_STRIP_DAYS = 15;

/** An odd integer in [3, 15]; absent or non-numeric gives 5, an even number drops to the odd one below. */
export function normaliseStripDays(n: unknown): number {
  if (typeof n !== "number" || !Number.isFinite(n)) return DEFAULT_STRIP_DAYS;
  let d = Math.floor(n);
  if (d % 2 === 0) d -= 1;
  return Math.min(MAX_STRIP_DAYS, Math.max(MIN_STRIP_DAYS, d));
}

export const DEFAULT_PANEL_FRACTION = 2 / 3;

/** A fraction in [0.3, 1]; absent or invalid gives 2/3. */
export function normalisePanelFraction(n: unknown): number {
  if (typeof n !== "number" || !Number.isFinite(n)) return DEFAULT_PANEL_FRACTION;
  return Math.min(1, Math.max(0.3, n));
}

/** CSS length for `--mp-panel-max` (the widest extent of drawer panels), e.g. "66.667vw". */
export function panelMaxCss(fraction: number): string {
  return `${Math.round(fraction * 100000) / 1000}vw`;
}

export const DEFAULT_PANEL_HEIGHT_FRACTION = 0.6;

/** A fraction in [0.3, 1]; absent or invalid gives 0.6. */
export function normalisePanelHeightFraction(n: unknown): number {
  if (typeof n !== "number" || !Number.isFinite(n)) return DEFAULT_PANEL_HEIGHT_FRACTION;
  return Math.min(1, Math.max(0.3, n));
}

/** CSS length for `--mp-panel-max-h` (the tallest the left drawer may be), e.g. "60vh". */
export function panelMaxHeightCss(fraction: number): string {
  return `${Math.round(fraction * 100000) / 1000}vh`;
}

export const DEFAULT_ACTIVE_HEIGHT_FRACTION = 0.5;

/** A fraction in [0.2, 1]; absent or invalid gives 0.5. */
export function normaliseActiveHeightFraction(n: unknown): number {
  if (typeof n !== "number" || !Number.isFinite(n)) return DEFAULT_ACTIVE_HEIGHT_FRACTION;
  return Math.min(1, Math.max(0.2, n));
}

/** `ui.activeLayers` (app.json): the "On the map" section of the Layers panel. */
function activeLayersConfig(ui: object): { startExpanded?: unknown; maxHeight?: unknown } {
  const a = (ui as { activeLayers?: unknown }).activeLayers;
  return a && typeof a === "object" ? (a as { startExpanded?: unknown; maxHeight?: unknown }) : {};
}

/** Feature sections of the point popup (app.json `ui.featurePopup`). Sizes are CSS px. */
export interface FeaturePopupSpec {
  /** Popup width while a feature section shows. */
  width: number;
  /** With nothing else to show, how long a click waits for a service query before it opens nothing. */
  queryWaitMs: number;
}

export const DEFAULT_FEATURE_POPUP: Readonly<FeaturePopupSpec> = { width: 420, queryWaitMs: 3000 };

/** `ui.featurePopup` with defaults for anything missing or invalid. */
export function resolveFeaturePopup(app: Pick<AppConfig, "ui">): FeaturePopupSpec {
  const c = app.ui?.featurePopup;
  const d = DEFAULT_FEATURE_POPUP;
  return {
    width: posNum(c?.width, d.width),
    queryWaitMs: posNum(c?.queryWaitMs, d.queryWaitMs),
  };
}

export function resolveUi(app: Pick<AppConfig, "ui">): UiSettings {
  const ui = app.ui ?? {};
  const theme = ui.theme === "dark" || ui.theme === "light" ? ui.theme : "system";
  return {
    defaultPanel: ui.defaultPanel ?? null,
    theme,
    dateStripDays: normaliseStripDays(ui.dateStrip?.days),
    maxPanelFraction: normalisePanelFraction(ui.maxPanelWidth),
    maxPanelHeightFraction: normalisePanelHeightFraction(ui.maxPanelHeight),
    legendStartCollapsed: ui.legend?.startCollapsed !== false,
    activeLayersStartExpanded: activeLayersConfig(ui).startExpanded === true,
    activeLayersMaxHeightFraction: normaliseActiveHeightFraction(activeLayersConfig(ui).maxHeight),
    dateBarCollapseHeight: normaliseCollapseHeight(ui.dateBar?.collapseBelowHeight),
    windows: Object.fromEntries(Object.entries(ui.windows ?? {}).map(([id, c]) => [id, normaliseWindow(c)])),
  };
}

/** Value for <html data-theme>: a forced theme, or null so CSS follows prefers-color-scheme. */
export function themeAttribute(theme: ThemeMode): "dark" | "light" | null {
  return theme === "system" ? null : theme;
}

export const DEFAULT_COLLAPSE_HEIGHT = 420;

/** A height in px from 0 (off) to 2000; absent or invalid gives 420. */
export function normaliseCollapseHeight(n: unknown): number {
  if (typeof n !== "number" || !Number.isFinite(n)) return DEFAULT_COLLAPSE_HEIGHT;
  return Math.min(2000, Math.max(0, Math.round(n)));
}
