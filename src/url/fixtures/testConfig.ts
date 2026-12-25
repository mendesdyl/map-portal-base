// The site's own config as the app loads it, plus two layers these tests can rely on whatever the demo shows.
import { readFileSync } from "node:fs";
import path from "node:path";
import { buildConfig } from "../../core/config";
import type { AppConfig, Config, LayerConfig } from "../../core/types";

const root = path.resolve(__dirname, "../../..");
export const json = (f: string) => JSON.parse(readFileSync(path.join(root, "public/config", f), "utf8"));

const layer = (over: Partial<LayerConfig> & Pick<LayerConfig, "id">): LayerConfig => ({
  title: over.id,
  group: "sst",
  kind: "data",
  status: "active",
  source: {
    type: "gibs-wmts",
    url: "https://tiles.example/{YYYY}-{MM}-{DD}/{z}/{y}/{x}.png",
    layer: over.id,
    maxZoom: 7,
    colormap: "https://tiles.example/colormap.xml",
    time: { step: "P1D" },
  },
  style: {
    palette: "turbo",
    min: 271,
    max: 310,
    scale: "linear",
    sliderMin: 260,
    sliderMax: 320,
    units: "K",
  },
  ...over,
});

/** `temp` (colour range 271 to 310) and `level`; both have the id an older portal's links used. */
export const TEST_LAYERS: LayerConfig[] = [
  layer({ id: "temp", legacyId: "tempOld" }),
  layer({ id: "level", legacyId: "LEVELc" }),
];

export function testConfig(): Config {
  const app = json("app.json") as AppConfig;
  const layers = app.layerFiles.flatMap((f) => json(f).layers as LayerConfig[]);
  return buildConfig(
    app,
    [...layers, ...TEST_LAYERS],
    json("layertree.json").groups,
    json("palettes.json").palettes,
  );
}
