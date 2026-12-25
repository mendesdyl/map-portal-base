// The per-layer buttons that come with the base, as a feature.
import type { Feature } from "../ui/registry";
import { cartTool, downloadTool } from "../ui/tools/dataButtons";
import { infoTool } from "../ui/tools/infoDialog";
import { paletteTool } from "../ui/tools/paletteEditor";
import { studyLayerTool } from "../ui/tools/studyLayer";

const TOOLS = {
  palette: paletteTool,
  study: studyLayerTool,
  info: infoTool,
  download: downloadTool,
  cart: cartTool,
} as const;

export type StandardLayerTool = keyof typeof TOOLS;

/** `omit`: buttons to leave out, or to replace with the portal's own under the same id. */
export function layerTools({ omit = [] }: { omit?: readonly StandardLayerTool[] } = {}): Feature {
  return {
    id: "layer-tools",
    setup(api) {
      for (const tool of Object.values(TOOLS)) if (!omit.some((x) => x === tool.id)) api.tool(tool);
    },
  };
}
