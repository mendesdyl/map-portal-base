// The demo with a few map tools, for the tests in e2e/visual. "#box=380x800" puts it in a box of that size in the
// corner of the page, as a site that embeds a portal would.
import {
  layerTools,
  standardPanels,
  standardSources,
  startPortal,
  type Feature,
  type MapTool,
} from "../../src/index";

const tools: Omit<MapTool, "run">[] = [
  { id: "area", label: "Pick an area", icon: "crosshair", key: "p" },
  { id: "compare", label: "Compare two days", icon: "copy" },
  { id: "record", label: "Play the days", icon: "play" },
];
const mapTools: Feature = {
  id: "look-tools",
  setup: (api) => tools.forEach((t) => api.tool({ ...t, run: () => undefined })),
};

const mount = document.getElementById("portal") as HTMLElement;
const box = /box=(\d+)x(\d+)/.exec(location.hash);
if (box) {
  mount.style.inlineSize = `${box[1]}px`;
  mount.style.blockSize = `${box[2]}px`;
}

const portal = await startPortal({
  mount,
  configUrl: "/config/",
  features: [standardSources(), standardPanels(), layerTools(), mapTools],
});
(window as unknown as { __mp: typeof portal.ctx }).__mp = portal.ctx;
