import { describe, expect, it } from "vitest";
import { formatRange, layerRange } from "./layerRange";

const L = (title: string, statusNote?: string) => ({ title, statusNote });

describe("layerRange", () => {
  it("prefers the snapshot for both ends", () => {
    const r = layerRange(L("X", "last file 2016-12-31"), { start: "2012-01-02", latest: "2026-11-20" });
    expect(r).toEqual({ start: "2012-01-02", end: "2026-11-20" });
    expect(formatRange(r)).toBe("2012-01-02 to 2026-11-20");
  });
  it("reads the end from the status note and ignores Verified/checked dates", () => {
    expect(layerRange(L("X", "Product ended: last file 2016-12-31. Verified 2026-12-14.")).end).toBe(
      "2016-12-31",
    );
    expect(
      layerRange(L("X", "the Daily series stops at 2024-01-18 (ohc.nc). Verified 2026-12-14.")).end,
    ).toBe("2024-01-18");
    expect(layerRange(L("X", "last daily file 2022-08-28 (JPL). Verified 2026-12-14.")).end).toBe(
      "2022-08-28",
    );
    expect(layerRange(L("X", "last monthly file starts 2022-08-01 (JPL)")).end).toBe("2022-08-01");
    expect(layerRange(L("X", "last annual file is 2021 (JPLMUR_2021001). Verified 2026-12-14.")).end).toBe(
      "2021",
    );
    expect(layerRange(L("X", "No data after 2026-11-20")).end).toBe("2026-11-20");
    expect(layerRange(L("X", "S-NPP data end 2026-11-20.")).end).toBe("2026-11-20");
    expect(
      layerRange(L("X", "No daily file exists after 2024-12-31 (404 since 2025-01-01, checked 2026-12-14)."))
        .end,
    ).toBe("2024-12-31");
    expect(
      layerRange(
        L(
          "X",
          "No daily file for any date since at least 2026-09-01 (last found 2026-03-01; checked 2026-12-14).",
        ),
      ).end,
    ).toBe("2026-03-01");
  });
  it("reads 'up to' in a note, but not the day it was checked", () => {
    const note = "GIBS has tiles up to 2026-11-02 only. Repointed on 2026-12-15 (checked 2026-12-24).";
    expect(layerRange(L("X", note)).end).toBe("2026-11-02");
  });
  it("falls back to the title", () => {
    expect(layerRange(L("Blended 5km Night (2002-2016)"))).toEqual({ start: "2002", end: "2016" });
    expect(layerRange(L("Metop-A ASCAT (ascending,Daily,Ended 20211115)")).end).toBe("2021-11-15");
    expect(layerRange(L("ACSPO (v2.9, Ended 2022)")).end).toBe("2022");
    expect(layerRange(L("ACSPO (v2.71, ended 1/2023)")).end).toBe("2023-01");
    expect(layerRange(L("Heat Content (Atlantic Daily stops 18-Jan-2024)")).end).toBe("2024-01-18");
  });
  it("formats the partial cases", () => {
    expect(formatRange({ start: null, end: "2026-11-20" })).toBe("until 2026-11-20");
    expect(formatRange({ start: "2012", end: null })).toBe("from 2012");
    expect(
      formatRange(layerRange(L("Some layer", "No daily files found (404 for every sampled date)."))),
    ).toBe("Ended");
    expect(formatRange({ start: "2012-01-02", end: "2026-11-20" })).toBe("2012-01-02 to 2026-11-20");
  });
});
