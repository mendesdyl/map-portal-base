import { describe, expect, it } from "vitest";
import type { AppConfig, Config, LayerConfig, LayerFallback, ServiceConfig } from "../../core/types";
import {
  coverageFacts,
  describeStep,
  doiPieces,
  doiUrl,
  formatArea,
  infoContent,
  serviceRows,
  withoutOwn,
} from "./infoFields";

const cfg: LayerConfig = {
  id: "x",
  title: "X product",
  group: "g",
  kind: "data",
  status: "active",
  description: "About X",
  info: {
    url: "https://example.test/x",
    doi: "doi.org/10.1/abc",
    sampleImage: "https://example.test/x.png",
    metadataUrl: "https://example.test/iso",
    coverageUrl: "https://example.test/wcs?request=GetCapabilities",
  },
  source: {
    type: "thredds-wms",
    base: "https://example.test/wms/",
    layer: "v",
    params: {},
    styleSyntax: "boxfill",
    time: { code: "d", step: "P1D" },
  },
  style: { palette: "p", min: 0, max: 1, scale: "linear", sliderMin: 0, sliderMax: 1, units: "degC" },
  data: { erddapSubset: "https://example.test/erddap/griddap/abc123.nc?v%5B(S)%5D" },
};

describe("info content", () => {
  it("lists the version and data type of the product drawing", () => {
    const own: LayerConfig = { ...cfg, version: "2.8", dataType: "NRT" };
    const pick = (c: ReturnType<typeof infoContent>) =>
      c.facts.filter((f) => f.label === "Version" || f.label === "Data type").map((f) => f.value);
    expect(pick(infoContent(own))).toEqual(["2.8", "Near real-time"]);
    const stand: LayerFallback = { service: "s", product: "p", source: cfg.source, dataType: "STD" };
    expect(pick(infoContent(own, undefined, stand))).toEqual(["Standard (science quality)"]);
  });

  it("maps config fields to facts and links", () => {
    const c = infoContent(cfg, "Dec 13, 2026");
    expect(c.sampleImage).toBe("https://example.test/x.png");
    expect(c.facts).toEqual([
      { label: "Time step", value: "Daily" },
      { label: "Latest available", value: "Dec 13, 2026" },
      { label: "Units", value: "degC", kind: "units" },
    ]);
    expect(c.links.map((l) => l.label)).toEqual([
      "Product page",
      "DOI",
      "ISO metadata",
      "Coverage (THREDDS WCS GetCapabilities)",
    ]);
    expect(c.links[1]!.url).toBe("https://doi.org/10.1/abc");
    expect(c.coverageDoc).toBe(true);
  });
  it("omits what config lacks", () => {
    const c = infoContent({ ...cfg, info: undefined, data: undefined, description: undefined });
    expect(c.links).toEqual([]);
    expect(c.sampleImage).toBeUndefined();
    expect(c.coverageDoc).toBe(false);
  });
  it("normalises DOIs and steps", () => {
    expect(doiUrl("http://dx.doi.org/10.1/x")).toBe("https://dx.doi.org/10.1/x");
    expect(doiUrl("10.1016/j.rse")).toBe("https://doi.org/10.1016/j.rse");
    expect(describeStep("PT10M")).toBe("10-minute");
    expect(describeStep("P8D")).toBe("8-day");
    expect(describeStep("P1M")).toBe("Monthly");
    expect(describeStep("junk")).toBeUndefined();
  });
});

const app = {
  hosts: { "example.test": { cors: false, service: "own" } },
} as unknown as AppConfig;
const services = new Map<string, ServiceConfig>([
  ["own", { id: "own", name: "Own server", url: "https://own.test/" }],
  [
    "other",
    {
      id: "other",
      name: "Other service",
      url: "https://other.test/",
      attribution: "Other (https://doi.org/10.1/z).",
      licenseUrl: "https://other.test/licence",
    },
  ],
]);
const spare: LayerFallback = {
  service: "other",
  product: "Spare product",
  differs: "Coarser.",
  source: { ...cfg.source, base: "https://spare.test/", time: { code: "m", step: "P1M" } } as never,
};
const config = { app, services } as Pick<Config, "app" | "services">;

describe("service rows", () => {
  const withSpare = { ...cfg, fallbacks: [spare] };
  it("names the layer's own service", () => {
    const r = serviceRows(config, withSpare, 0);
    expect(r.via).toEqual({ name: "Own server", url: "https://own.test/" });
    expect(r.fallback).toBeUndefined();
  });
  it("describes the replacement in use, with credit and licence", () => {
    const r = serviceRows(config, withSpare, 1);
    expect(r.via.name).toBe("Other service");
    expect(r.fallback).toEqual({ product: "Spare product", differs: "Coarser.", usual: "Own server" });
    expect(r.credit).toContain("Other (");
    expect(r.licenceUrl).toBe("https://other.test/licence");
    expect(
      serviceRows(config, { ...withSpare, fallbacks: [{ ...spare, attribution: "Mine" }] }, 1).credit,
    ).toBe("Mine");
  });
  it("falls back to the host name for an unknown service", () => {
    const r = serviceRows({ app: { ...app, hosts: {} }, services }, cfg, 0);
    expect(r.via).toEqual({ name: "example.test", url: "https://example.test/" });
  });
  it("uses the replacement's time step and drops the usual source's latest date", () => {
    const labels = infoContent({ ...cfg, attribution: "NOAA" }, "today", spare).facts;
    expect(labels).toContainEqual({ label: "Time step", value: "Monthly" });
    expect(labels.map((f) => f.label)).not.toContain("Latest available");
    expect(labels.map((f) => f.label)).not.toContain("Source");
  });
  it("drops the units for a replacement that paints its own colours", () => {
    const own = { ...spare, source: { type: "arcgis-image", url: "https://spare.test/x" } as never };
    expect(infoContent(cfg, undefined, own).facts.map((f) => f.label)).not.toContain("Units");
  });
  it("links the DOI inside a credit line", () => {
    expect(doiPieces("A (https://doi.org/10.1/z). B")).toEqual([
      { text: "A (" },
      { text: "https://doi.org/10.1/z", url: "https://doi.org/10.1/z" },
      { text: "). B" },
    ]);
  });
});

describe("coverage", () => {
  it("does not call dates available once the layer's own files are out of reach", () => {
    expect(
      withoutOwn([
        { label: "Time step", value: "Daily" },
        { label: "Latest available", value: "13 Dec 2026" },
        { label: "Time coverage", value: "15 Jan 2024 to 13 Dec 2026" },
      ]),
    ).toEqual([
      { label: "Time step", value: "Daily" },
      { label: "Last known dates", value: "15 Jan 2024 to 13 Dec 2026" },
    ]);
  });
  it("writes time and area rows from the first source that has them", () => {
    expect(coverageFacts({ start: "2020-01-02" }, { extent: [-180, -90, 180, 0] })).toEqual([
      { label: "Time coverage", value: "2 Jan 2020 to present" },
      { label: "Area covered", value: "180°W to 180°E, 90°S to 0°" },
    ]);
    expect(coverageFacts({ end: "2020-01-02" })[0]!.value).toBe("up to 2 Jan 2020");
    expect(coverageFacts({}, undefined)).toEqual([]);
    expect(formatArea([-70.254, 10, -60, 20])).toBe("70.25°W to 60°W, 10°N to 20°N");
  });
});
