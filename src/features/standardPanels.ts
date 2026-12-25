// The drawer panels that come with the base, as a feature. Layers and Basemaps are needed for the first paint;
// the rest load their code when first opened, so it stays out of the entry bundle.
import type { PanelDef } from "../ui/panels";
import type { Feature } from "../ui/registry";
import "../ui/panels/mp-basemap-panel";
import "../ui/panels/mp-layers-panel";

const PANELS = [
  { id: "layers", label: "Layers", icon: "layers", tag: "mp-layers-panel", order: 10, key: "l" },
  // No panel of its own: the rail button (count in a circle, shortcut A) opens the Layers panel with its
  // "On the map" section expanded and focused.
  {
    id: "active",
    label: "Active layers",
    icon: "layers",
    tag: "mp-layers-panel",
    order: 20,
    key: "a",
    count: { mode: "icon", get: (s) => s.layers.length },
    opens: { panel: "layers", section: "active" },
  },
  {
    id: "toolkit",
    label: "Toolkit",
    icon: "toolkit",
    tag: "mp-toolkit-panel",
    order: 25,
    module: "toolkit",
    key: "t",
    load: () => import("../ui/panels/mp-toolkit-panel"),
  },
  { id: "basemaps", label: "Basemaps", icon: "map", tag: "mp-basemap-panel", order: 30, key: "b" },
  {
    id: "cart",
    label: "Download cart",
    icon: "cart",
    tag: "mp-cart-panel",
    order: 40,
    key: "c",
    count: {
      mode: "badge",
      get: (_state, ctx) => ctx.cart.list().length,
      subscribe: (fn, ctx) => ctx.cart.subscribe(fn),
      name: (label, n) => `${label}, ${n} item${n === 1 ? "" : "s"}`,
    },
    load: () => import("../ui/panels/mp-cart-panel"),
  },
  {
    id: "userdata",
    label: "My data",
    icon: "place",
    tag: "mp-userdata-panel",
    order: 45,
    module: "userData",
    key: "m",
    load: () => import("../ui/panels/mp-userdata-panel"),
  },
  {
    id: "help",
    label: "Help",
    icon: "help",
    tag: "mp-help-panel",
    order: 900,
    placement: "bottom",
    key: "?",
    load: () => import("../ui/panels/mp-help-panel"),
  },
] as const satisfies readonly PanelDef[];

export type StandardPanel = (typeof PANELS)[number]["id"];

/** `omit`: panels to leave out, or to replace with the portal's own under the same id. */
export function standardPanels({ omit = [] }: { omit?: readonly StandardPanel[] } = {}): Feature {
  return {
    id: "standard-panels",
    setup(api) {
      for (const panel of PANELS) if (!omit.includes(panel.id)) api.panel(panel);
    },
  };
}
