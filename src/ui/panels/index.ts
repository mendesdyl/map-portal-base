// Registers every drawer panel. Layers and Basemaps register themselves (they are
// needed for first paint). The rest are registered here with a `load` that imports their module on
// first use, so their code (and the tools only they use) is not in the entry bundle.
import { registerPanel } from "../panels";
import { cart } from "../tools/dataAccessState";
import "./cw-layers-panel";
import "./cw-basemap-panel";
import "../tools/dataButtons";
import "../tools/timeseriesButton";

// No panel of its own: the rail button (count in a circle, shortcut A) opens the Layers panel with its
// "On the map" section expanded and focused.
registerPanel({
  id: "active",
  label: "Active layers",
  icon: "layers",
  tag: "cw-layers-panel",
  order: 20,
  key: "a",
  count: { mode: "icon", get: (s) => s.layers.length },
  opens: { panel: "layers", section: "active" },
});

registerPanel({
  id: "toolkit",
  label: "Toolkit",
  icon: "toolkit",
  tag: "cw-toolkit-panel",
  order: 25,
  module: "toolkit",
  key: "t",
  load: () => import("./cw-toolkit-panel"),
});
registerPanel({
  id: "cart",
  label: "Download cart",
  icon: "cart",
  tag: "cw-cart-panel",
  order: 40,
  key: "c",
  count: {
    mode: "badge",
    get: () => cart.list().length,
    subscribe: (fn) => cart.subscribe(fn),
    name: (label, n) => `${label}, ${n} item${n === 1 ? "" : "s"}`,
  },
  load: () => import("./cw-cart-panel"),
});
registerPanel({
  id: "userdata",
  label: "My data",
  icon: "place",
  tag: "cw-userdata-panel",
  order: 45,
  module: "userData",
  key: "m",
  load: () => import("./cw-userdata-panel"),
});
registerPanel({
  id: "help",
  label: "Help",
  icon: "help",
  tag: "cw-help-panel",
  order: 900,
  placement: "bottom",
  key: "?",
  load: () => import("./cw-help-panel"),
});
