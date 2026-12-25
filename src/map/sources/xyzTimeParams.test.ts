import { describe, expect, it } from "vitest";
import type { XyzTimeSource } from "../../core/types";
import { dayWindow, minuteWindow } from "../../time/window";
import { TILE_LAYERS } from "./fixtures/tileLayers";
import { rowsAt, tileUrl } from "./xyzTimeParams";

const src = (id: string) => TILE_LAYERS.find((l) => l.id === id)!.source as XyzTimeSource;
describe("xyz-time tile URLs", () => {
  it("year folder, compact date, level, row_col from the top", () => {
    expect(tileUrl(src("daily"), dayWindow("2026-12-10"), [3, 5, 2])).toBe(
      "https://gibs.earthdata.nasa.gov/daily/2026/20261210/3/2_5.png",
    );
  });
  it("an undated layer has no date", () => {
    const a = tileUrl(src("undated"), dayWindow("2026-12-10"), [2, 3, 1]);
    const b = tileUrl(src("undated"), dayWindow("2020-01-01"), [2, 3, 1]);
    expect(a).toBe("https://gibs.earthdata.nasa.gov/mask/2/1_3.png");
    expect(b).toBe(a);
  });
  it("day of year + HHmm, disk level is zoom + 1, TMS row from the bottom", () => {
    // 2026-12-14 is day 348; zoom 3 has 8 rows, so row 2 from the top is row 5 from the bottom.
    expect(tileUrl(src("ten-minutes"), minuteWindow("2026-12-14T20:10Z"), [3, 2, 2])).toBe(
      "https://closed.example/disk/20263482010/4/2/5.png",
    );
    expect(tileUrl(src("ten-minutes"), minuteWindow("2026-01-05T03:00Z"), [0, 1, 0])).toBe(
      "https://closed.example/disk/20260050300/1/1/0.png",
    );
  });
  it("rows double per level from a one-tile-tall root", () => {
    expect([0, 1, 4, 7].map((z) => rowsAt(src("daily"), z))).toEqual([1, 2, 16, 128]);
    expect(rowsAt(src("undated"), 3)).toBe(8);
  });
});
