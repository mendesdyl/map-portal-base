// Drawer panels shown in the icon rail. A feature brings them through PortalApi.panel; the rail and drawer
// render whatever is registered, in `order`.
import type { AppState } from "../core/types";
import type { AppContext } from "./context";
import type { IconShape } from "./icons";

/**
 * A number the shell shows on a panel's rail button. "badge" draws a small corner badge (hidden at
 * 0) over the icon; "icon" replaces the icon with the number in a circle (0 is shown).
 */
export interface PanelCount {
  mode: "badge" | "icon";
  /** The number to show. Called on every shell render and after each state change. */
  get: (state: AppState, ctx: AppContext) => number;
  /** For counts that live outside AppState: call `fn` when it may have changed; returns an unsubscribe. */
  subscribe?: (fn: () => void, ctx: AppContext) => () => void;
  /** Accessible name (and tooltip base) for the button. Default: `${label} (${n})`. */
  name?: (label: string, n: number) => string;
}

/** What the shell uses of a panel's element. */
export interface PanelElement extends HTMLElement {
  ctx?: AppContext;
  updateComplete?: Promise<unknown>;
  /** Move focus to the first control. */
  focusFirst?(): void;
  /** Expand a section and move focus to it. False when there is no such section or nothing in it. */
  reveal?(section: string): boolean;
}

export interface PanelDef {
  id: string;
  label: string;
  icon: IconShape;
  /** Custom element tag; the element receives the `ctx` property (see PanelElement). */
  tag: string;
  order: number;
  /** app.json `modules` key; when set to false the panel is hidden. Absent = always on. */
  module?: string;
  placement?: "top" | "bottom";
  /** Keyboard shortcut (single key, no modifiers) that opens the panel. */
  key?: string;
  /**
   * A rail entry with no panel of its own: its button opens another panel (`panel`) and tells it to
   * reveal `section` (see PanelElement). `tag` is unused for such an entry.
   */
  opens?: { panel: string; section: string };
  /** A count shown on the rail button (see PanelCount). */
  count?: PanelCount;
  /**
   * Loads the module that defines `tag` (a dynamic `import()`), so a panel that is not needed for
   * first paint stays out of the entry bundle. The shell awaits it before opening the panel.
   */
  load?: () => Promise<unknown>;
}

/** The panels that app.json `modules` has not switched off, in the order given. */
export function shownPanels(panels: PanelDef[], modules: Record<string, boolean>): PanelDef[] {
  return panels.filter((p) => !p.module || modules[p.module] !== false);
}
