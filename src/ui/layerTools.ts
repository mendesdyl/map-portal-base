// Per-layer tool buttons, shown in the shared tool row (`layerCardTools.ts`) of the layer tree rows
// and the "On the map" cards. Tools register their buttons here (info, download, cart, study layer); palette editing has its own window (`tools/paletteEditor.ts`).
import type { LayerConfig, LayerInstance } from "../core/types";
import type { AppContext } from "./context";
import type { IconName } from "./icons";

export interface LayerToolButton {
  id: string;
  label: string;
  icon: IconName;
  order: number;
  applies(cfg: LayerConfig): boolean;
  run(ctx: AppContext, inst: LayerInstance, cfg: LayerConfig, trigger: HTMLElement): void;
}

const buttons = new Map<string, LayerToolButton>();

export function registerLayerButton(b: LayerToolButton): void {
  buttons.set(b.id, b);
}
export function layerButtons(cfg: LayerConfig): LayerToolButton[] {
  return [...buttons.values()].filter((b) => b.applies(cfg)).sort((a, b) => a.order - b.order);
}
