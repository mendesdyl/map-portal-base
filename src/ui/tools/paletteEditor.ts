// Entry point to the palette editor window (M13 WP2). Callers (layer cards) use only this module,
// so the window's code (mp-palette-window, mp-float-window, the handle maths) loads on first use.
import type { LayerConfig, LayerInstance } from "../../core/types";
import type { AppContext } from "../context";
import { isRepainted, type LayerTool } from "../registry";
import { canStyle } from "./styleLogic";

/** Open (or retarget) the palette editor for one layer instance; focus returns to `trigger` on close. */
export function openPaletteEditor(
  ctx: AppContext,
  inst: LayerInstance,
  cfg: LayerConfig,
  trigger?: HTMLElement,
): void {
  void import("./mp-palette-window").then((m) => m.showPaletteWindow(ctx, inst, cfg, trigger));
}

export const paletteTool: Readonly<LayerTool> = {
  id: "palette",
  scope: "layer",
  label: "Edit palette",
  icon: "tune",
  order: 0,
  applies: (cfg, drawn, ctx) => canStyle(cfg, drawn, isRepainted(ctx.registry, drawn)),
  run: openPaletteEditor,
};
