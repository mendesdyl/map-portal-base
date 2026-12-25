// ★ Study layer: clone a product as a separate instance pinned to what it shows now, so two dates
// can be compared side by side. Pinned instances ignore later changes of the window and carry `d=` in the URL.
import { cloneAt } from "../../core/actions";
import { shownWindow } from "../../time/layerWindow";
import type { LayerTool } from "../registry";

export const studyLayerTool: Readonly<LayerTool> = {
  id: "study",
  scope: "layer",
  label: "Add to study layers",
  icon: "star",
  order: 10,
  applies: (cfg) => "time" in cfg.source && Boolean(cfg.source.time),
  run: (ctx, inst, cfg) =>
    ctx.store.update((s) => cloneAt(s, inst.uid, shownWindow(cfg.source, inst, s).when)),
};
