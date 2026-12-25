import { describe, expect, it } from "vitest";
import type { AppState, LayerInstance, XyzTimeSource } from "../../core/types";
import { TILE_LAYERS } from "./fixtures/tileLayers";
import { rowsAt, slotFor, tileUrl } from "./xyzTimeParams";

const src = (id: string) => TILE_LAYERS.find((l) => l.id === id)!.source as XyzTimeSource;
const inst = (id: string, date?: string): LayerInstance => ({
  uid: `u-${id}`,
  id,
  opacity: 1,
  visible: true,
  ...(date ? { date } : {}),
});
const st = (date: string, time: string | null = null) => ({ date, time }) as unknown as AppState;

describe("xyz-time slots", () => {
  it("daily sources ignore the time of day", () => {
    expect(slotFor(src("daily"), inst("daily"), st("2026-12-10", "13:00"))).toEqual({
      date: "2026-12-10",
      time: null,
    });
  });
  it("sub-daily sources snap to the 10-minute step and default to 00:00", () => {
    expect(slotFor(src("ten-minutes"), inst("ten-minutes"), st("2026-12-10", "13:47"))).toEqual({
      date: "2026-12-10",
      time: "13:40",
    });
    expect(slotFor(src("ten-minutes"), inst("ten-minutes"), st("2026-12-10"))).toEqual({
      date: "2026-12-10",
      time: "00:00",
    });
  });
  it("a date-pinned instance keeps its own date", () => {
    expect(slotFor(src("daily"), inst("daily", "2026-01-02"), st("2026-12-10")).date).toBe("2026-01-02");
  });
});

describe("xyz-time tile URLs", () => {
  it("year folder, compact date, level, row_col from the top", () => {
    expect(tileUrl(src("daily"), { date: "2026-12-10", time: null }, [3, 5, 2])).toBe(
      "https://gibs.earthdata.nasa.gov/daily/2026/20261210/3/2_5.png",
    );
  });
  it("an undated layer has no date", () => {
    const a = tileUrl(src("undated"), { date: "2026-12-10", time: null }, [2, 3, 1]);
    const b = tileUrl(src("undated"), { date: "2020-01-01", time: null }, [2, 3, 1]);
    expect(a).toBe("https://gibs.earthdata.nasa.gov/mask/2/1_3.png");
    expect(b).toBe(a);
  });
  it("day of year + HHmm, disk level is zoom + 1, TMS row from the bottom", () => {
    // 2026-12-14 is day 348; zoom 3 has 8 rows, so row 2 from the top is row 5 from the bottom.
    expect(tileUrl(src("ten-minutes"), { date: "2026-12-14", time: "20:10" }, [3, 2, 2])).toBe(
      "https://closed.example/disk/20263482010/4/2/5.png",
    );
    expect(tileUrl(src("ten-minutes"), { date: "2026-01-05", time: "03:00" }, [0, 1, 0])).toBe(
      "https://closed.example/disk/20260050300/1/1/0.png",
    );
  });
  it("rows double per level from a one-tile-tall root", () => {
    expect([0, 1, 4, 7].map((z) => rowsAt(src("daily"), z))).toEqual([1, 2, 16, 128]);
    expect(rowsAt(src("undated"), 3)).toBe(8);
  });
});
