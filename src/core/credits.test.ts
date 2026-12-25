import { describe, expect, it } from "vitest";
import { formatSource, sourceCredits, linkParts } from "./credits";
import type { AppState, Config, LayerConfig, LayerInstance } from "./types";

const layer = (id: string, attribution?: string) => ({ id, attribution }) as LayerConfig;
const inst = (id: string, visible = true) => ({ uid: id, id, opacity: 1, visible }) as LayerInstance;
const config = {
  app: {
    basemaps: [
      { id: "a", attribution: "Imagery © Esri." },
      { id: "b", attribution: "NASA GIBS" },
    ],
  },
  layers: new Map(
    [layer("x", "Data Office"), layer("y", "Research Lab"), layer("z"), layer("x2", "Data Office")].map(
      (l) => [l.id, l],
    ),
  ),
} as unknown as Config;
const state = (basemap: string, layers: LayerInstance[]) => ({ basemap, layers }) as AppState;

describe("sourceCredits", () => {
  it("lists the basemap, then layers bottom to top, once each", () => {
    const s = state("b", [inst("x"), inst("y"), inst("x2")]);
    expect(sourceCredits(config, s)).toEqual(["NASA GIBS", "Data Office", "Research Lab"]);
  });
  it("skips hidden layers, layers without a credit and unknown ids; trims trailing punctuation", () => {
    const s = state("a", [inst("z"), inst("y", false), inst("nope"), inst("x")]);
    expect(sourceCredits(config, s)).toEqual(["Imagery © Esri", "Data Office"]);
  });
  it("falls back to the first basemap", () => {
    expect(sourceCredits(config, state("missing", []))).toEqual(["Imagery © Esri"]);
  });
});

describe("formatSource", () => {
  it("joins with semicolons", () => expect(formatSource(["a", "b"])).toBe("Source: a; b"));
  it("is empty without credits", () => expect(formatSource([])).toBe(""));
});

describe("linkParts", () => {
  it("turns https addresses into links and leaves the rest as text", () => {
    expect(linkParts("Made with X; https://doi.org/10.48670/moi-00165. Also <b>http://a.test</b>")).toEqual([
      { text: "Made with X; " },
      { text: "https://doi.org/10.48670/moi-00165", href: "https://doi.org/10.48670/moi-00165" },
      { text: ". Also <b>http://a.test</b>" },
    ]);
    expect(linkParts("plain")).toEqual([{ text: "plain" }]);
  });
});
