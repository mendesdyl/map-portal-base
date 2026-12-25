import { describe, expect, it } from "vitest";
import type { AppConfig, LayerConfig, LayerInstance } from "../core/types";
import { checkedLegend, legendOf, type LegendRequest } from "./legend";
import { dayWindow } from "../time/window";

const cfg = {
  id: "a",
  source: { type: "kml", url: "u" },
  legend: { url: "https://a.example/legend.png" },
} as unknown as LayerConfig;
const request: LegendRequest = {
  cfg,
  inst: { uid: "u", id: "a", palette: "turbo" } as LayerInstance,
  when: dayWindow("2026-12-10"),
  app: {} as AppConfig,
};

describe("legendOf", () => {
  it("is the config's own image, or none, without a builder", () => {
    expect(legendOf(undefined, request)).toEqual({ image: "https://a.example/legend.png" });
    const bare = { ...cfg, legend: undefined } as unknown as LayerConfig;
    expect(legendOf(undefined, { ...request, cfg: bare })).toEqual({ image: null });
  });
  it("lets the source type's builder replace the image", () => {
    const build = (r: LegendRequest) => ({ image: `${r.cfg.legend?.url}?palette=${r.inst.palette}` });
    expect(legendOf(build, request).image).toBe("https://a.example/legend.png?palette=turbo");
  });
  it("keeps the config's image when the builder only adds a caption", () => {
    expect(legendOf((r) => ({ caption: `file of ${r.when.end}` }), request)).toEqual({
      image: "https://a.example/legend.png",
      caption: "file of 2026-12-10",
    });
  });
});

describe("checkedLegend", () => {
  const one = { label: "Low", color: "#fff" };
  it.each<[string, unknown]>([
    ["nothing", undefined],
    ["null", null],
    ["an empty one", {}],
    ["no picture and no text", { image: null, caption: undefined }],
    [
      "all there is",
      {
        image: "a.png",
        caption: "A",
        classes: {
          field: "f",
          title: "T",
          unit: "m",
          breaks: [{ ...one, max: 1 }, { ...one, min: 1, max: 2 }, one],
          missing: one,
        },
      },
    ],
  ])("takes %s", (_what, legend) => {
    expect(checkedLegend(legend)).toBe(legend);
  });

  it.each<[string, unknown]>([
    ["the legend", "a.png"],
    ["the legend", Promise.resolve({ caption: "late" })],
    ["image", { image: 5 }],
    ["caption", { caption: ["a"] }],
    ["classes", { classes: "red" }],
    ["classes.title", { classes: { title: {}, breaks: [] } }],
    ["classes.unit", { classes: { unit: 1, breaks: [] } }],
    ["classes.breaks", { classes: {} }],
    ["classes.breaks", { classes: { breaks: { 0: one } } }],
    ["classes.breaks[1]", { classes: { breaks: [one, null] } }],
    ["classes.breaks[0].label", { classes: { breaks: [{ color: "#fff" }] } }],
    ["classes.breaks[0].color", { classes: { breaks: [{ label: "Low", color: 0xffffff }] } }],
    ["classes.breaks[0].min", { classes: { breaks: [{ ...one, min: "1" }] } }],
    ["classes.breaks[0].max", { classes: { breaks: [{ ...one, max: null }] } }],
    ["classes.missing.label", { classes: { breaks: [one], missing: { color: "#fff" } } }],
  ])("names what is wrong: %s", (where, legend) => {
    expect(() => checkedLegend(legend)).toThrow(`${where} is not`);
  });
});
