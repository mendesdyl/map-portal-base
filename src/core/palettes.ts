// Looking up a palette from palettes.json. Pure.
import type { PaletteConfig } from "./types";

export const paletteFor = (palettes: readonly PaletteConfig[], id: string): PaletteConfig | undefined =>
  palettes.find((p) => p.id === id);
