import { describe, expect, it } from "vitest";
import type { Extent4326, LayerConfig } from "../core/types";
import {
  GLOBAL_EXTENT,
  defaultLink,
  downloadLinks,
  extentLabel,
  formatCoord,
  hasDownloads,
  normalizeExtent,
  usesExtent,
  type DataRequest,
} from "./dataAccess";

const file = {
  id: "file",
  label: "Full file",
  help: "The whole file.",
  url: "https://d.example/sst/{YYYY}/{YYYYMMDD}{HH}{mm}-sst.nc",
};
const subset = {
  id: "subset",
  label: "Subset",
  url: "https://d.example/cut?bbox={south},{west},{north},{east}&time={start}/{end}",
  filename: "sst_{start}_{end}.nc",
};
const layer = (downloads?: LayerConfig["downloads"], step = "P1D") =>
  ({
    id: "sst",
    title: "SST",
    source: { type: "xyz-time", time: { step } },
    ...(downloads ? { downloads } : {}),
  }) as unknown as LayerConfig;
const req = (date: string, dateEnd: string | null = null, time: string | null = null): DataRequest => ({
  date,
  time,
  dateEnd,
});
const BOX: Extent4326 = [-72.25, 35, -64.5, 41.5];

describe("coordinates", () => {
  it("formats up to 4 decimals without trailing zeros", () => {
    expect(formatCoord(-72.25)).toBe("-72.25");
    expect(formatCoord(35)).toBe("35");
    expect(formatCoord(12.345678)).toBe("12.3457");
  });
  it("orders and clamps extents", () => {
    expect(normalizeExtent([200, 95, -200, -95])).toEqual([-180, -90, 180, 90]);
    expect(normalizeExtent([-60, 10, -70, 20])).toEqual([-70, 10, -60, 20]);
    expect(extentLabel([-70, 10, -60, 20])).toBe("W -70, S 10, E -60, N 20");
  });
});

describe("downloadLinks", () => {
  it("fills the date and extent, in config order, and names the file", () => {
    expect(downloadLinks(layer([file, subset]), req("2026-01-08"), BOX)).toEqual([
      {
        id: "file",
        label: "Full file",
        help: "The whole file.",
        url: "https://d.example/sst/2026/202601080000-sst.nc",
        filename: "202601080000-sst.nc",
        when: "2026-01-08",
      },
      {
        id: "subset",
        label: "Subset",
        url: "https://d.example/cut?bbox=35,-72.25,41.5,-64.5&time=2026-01-08/2026-01-08",
        filename: "sst_2026-01-08_2026-01-08.nc",
        when: "2026-01-08",
      },
    ]);
  });
  it("asks for a date range only where the link takes one; an end before the start is ignored", () => {
    const [whole, cut] = downloadLinks(layer([file, subset]), req("2026-01-08", "2026-01-11"), BOX);
    expect(whole!.when).toBe("2026-01-08");
    expect(cut!.url).toContain("time=2026-01-08/2026-01-11");
    expect(cut!.when).toBe("2026-01-08 to 2026-01-11");
    const early = downloadLinks(layer([subset]), req("2026-01-08", "2026-01-01"), BOX)[0]!;
    expect(early.url).toContain("time=2026-01-08/2026-01-08");
    expect(early.when).toBe("2026-01-08");
  });
  it("clamps the extent", () => {
    expect(downloadLinks(layer([subset]), req("2026-01-08"), [200, 95, -200, -95])[0]!.url).toContain(
      "bbox=-90,-180,90,180",
    );
  });
  it("asks a sub-daily product for one of its own slots", () => {
    const at = (step: string) =>
      downloadLinks(layer([file], step), req("2026-01-08", null, "12:07"), BOX)[0]!.filename;
    expect(at("PT1H")).toBe("202601081200-sst.nc");
    expect(at("PT5M")).toBe("202601081205-sst.nc");
  });
  it("falls back to the layer id when the URL has no file name", () => {
    const d = { id: "x", label: "X", url: "https://d.example/?d={start}" };
    expect(downloadLinks(layer([d]), req("2026-01-08"), BOX)[0]!.filename).toBe("sst");
  });
  it("offers nothing for a layer without downloads", () => {
    expect(downloadLinks(layer(), req("2026-01-08"), BOX)).toEqual([]);
    expect(hasDownloads(layer())).toBe(false);
    expect(hasDownloads(layer([]))).toBe(false);
    expect(hasDownloads(layer([file]))).toBe(true);
  });
});

describe("defaultLink (the cart button)", () => {
  const pick = (downloads: LayerConfig["downloads"], mode: "global" | "view" | "box") =>
    defaultLink(layer(downloads), req("2026-01-08"), mode, GLOBAL_EXTENT)?.id;
  it("takes the whole file for the global extent, and a subset for the view or a box", () => {
    expect([usesExtent(file), usesExtent(subset)]).toEqual([false, true]);
    expect(pick([file, subset], "global")).toBe("file");
    expect(pick([subset, file], "global")).toBe("file");
    expect(pick([file, subset], "view")).toBe("subset");
    expect(pick([file, subset], "box")).toBe("subset");
  });
  it("falls back to what the layer has", () => {
    expect(pick([subset], "global")).toBe("subset");
    expect(pick([file], "box")).toBe("file");
    expect(pick(undefined, "global")).toBeUndefined();
  });
});
