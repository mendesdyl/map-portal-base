import { describe, expect, it } from "vitest";
import palettesJson from "../../public/config/palettes.json";
import { paletteFor } from "./palettes";

describe("palettes.json", () => {
  const { palettes } = palettesJson;
  it("samples every palette low to high in as many colours, for the map and the colour bars", () => {
    for (const p of palettes) expect(p.stops, p.id).toHaveLength(16);
  });
  it("is looked up by id", () => {
    expect(paletteFor(palettes, "turbo")?.title).toBe("Turbo");
    expect(paletteFor(palettes, "nope")).toBeUndefined();
  });
});
