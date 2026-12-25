// Drawer panels shown in the icon rail. Milestones add panels by calling registerPanel() from
// their own module; the rail and drawer render whatever is registered, in `order`.
import type { AppState } from "../core/types";
import type { IconName } from "./icons";

/**
 * A number the shell shows on a panel's rail button. "badge" draws a small corner badge (hidden at
 * 0) over the icon; "icon" replaces the icon with the number in a circle (0 is shown).
 */
export interface PanelCount {
  mode: "badge" | "icon";
  /** The number to show. Called on every shell render and after each state change. */
  get: (state: AppState) => number;
  /** For counts that live outside AppState: call `fn` when it may have changed; returns an unsubscribe. */
  subscribe?: (fn: () => void) => () => void;
  /** Accessible name (and tooltip base) for the button. Default: `${label} (${n})`. */
  name?: (label: string, n: number) => string;
}

export interface PanelDef {
  id: string;
  label: string;
  icon: IconName;
  /** Custom element tag; the element receives the `ctx` property. */
  tag: string;
  order: number;
  /** app.json `modules` key; when set to false the panel is hidden. Absent = always on. */
  module?: string;
  placement?: "top" | "bottom";
  /** Keyboard shortcut (single key, no modifiers) that opens the panel. */
  key?: string;
  /**
   * A rail entry with no panel of its own: its button opens another panel (`panel`) and tells it to
   * reveal `section` (a window `mp-reveal` event; a section that handles it expands and takes focus).
   * `tag` is unused for such an entry.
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

const panels = new Map<string, PanelDef>();

export function registerPanel(def: PanelDef): void {
  panels.set(def.id, def);
}

export function listPanels(modules: Record<string, boolean>): PanelDef[] {
  return [...panels.values()]
    .filter((p) => !p.module || modules[p.module] !== false)
    .sort((a, b) => a.order - b.order);
}
