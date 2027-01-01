// Per-layer download buttons in the Active Layers panel: the download menu and add to cart. They show only
// when the layer's config has `downloads`.
import { hasDownloads } from "../../services/dataAccess";
import type { LayerTool } from "../registry";
import { MpDataMenu } from "./mp-data-menu";
import { addDefaultToCart, bindExtentOverlay } from "./dataAccessState";

export const downloadTool: Readonly<LayerTool> = {
  id: "download",
  scope: "layer",
  label: "Download data",
  icon: "download",
  order: 51,
  applies: hasDownloads,
  run(ctx, inst, cfg, trigger) {
    bindExtentOverlay(ctx);
    const { root } = ctx.scope;
    const open = root.querySelector<MpDataMenu>("mp-data-menu");
    if (open) {
      const same = open.trigger === trigger;
      open.remove();
      if (same) return; // the button toggles its own menu
    }
    const menu = document.createElement("mp-data-menu") as MpDataMenu;
    menu.ctx = ctx;
    menu.inst = inst;
    menu.cfg = cfg;
    menu.trigger = trigger;
    root.append(menu);
    void menu.updateComplete.then(() => menu.focusFirst());
  },
};

export const cartTool: Readonly<LayerTool> = {
  id: "cart",
  scope: "layer",
  label: "Add to download cart",
  icon: "cart",
  order: 52,
  applies: hasDownloads,
  run(ctx, inst, cfg) {
    bindExtentOverlay(ctx);
    // Not under the layer's own uid: that would take away what the layer says, such as that it failed.
    ctx.status.push({ level: "info", text: addDefaultToCart(ctx, inst, cfg), uid: `cart:${inst.uid}` });
  },
};
