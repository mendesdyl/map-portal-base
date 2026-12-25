// Entry point to the palette editor window (M13 WP2). Callers (layer cards) use only this module,
// so the window's code (mp-palette-window, mp-float-window, the handle maths) loads on first use.
import type { LayerConfig, LayerInstance } from "../../core/types";
import type { AppContext } from "../context";

/** Open (or retarget) the palette editor for one layer instance; focus returns to `trigger` on close. */
export function openPaletteEditor(
  ctx: AppContext,
  inst: LayerInstance,
  cfg: LayerConfig,
  trigger?: HTMLElement,
): void {
  void import("./mp-palette-window").then((m) => m.showPaletteWindow(ctx, inst, cfg, trigger));
}
