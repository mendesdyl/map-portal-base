// ★ Study layer: clone a product as a separate instance pinned to the current date, so two dates
// can be compared side by side. Pinned instances ignore later date changes and carry `d=` in the URL.
import { cloneAtDate } from "../../core/actions";
import type { LayerTool } from "../registry";

export const studyLayerTool: Readonly<LayerTool> = {
  id: "study",
  scope: "layer",
  label: "Add to study layers",
  icon: "star",
  order: 10,
  applies: (cfg) => "time" in cfg.source && Boolean(cfg.source.time),
  run: (ctx, inst) => ctx.store.update((s) => cloneAtDate(s, inst.uid)),
};
