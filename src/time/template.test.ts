import { describe, expect, it } from "vitest";
import { fillTileTokens, fillTimeTokens, gridResolutions, snapTime } from "./template";

const COMPACT = "https://x/truecolor/{YYYY}/{YYYYMMDD}/{z}/{y}_{x}.png";
const DAY_NUMBER = "https://x/disk/{YYYY}{DOY}{HH}{mm}/{z}/{x}/{-y}.png";

describe("fillTimeTokens", () => {
  it("fills the year and compact date, leaving tile tokens", () => {
    expect(fillTimeTokens(COMPACT, "2026-12-12")).toBe("https://x/truecolor/2026/20261212/{z}/{y}_{x}.png");
  });
  it("fills day of year, hour and minute", () => {
    expect(fillTimeTokens(DAY_NUMBER, "2026-12-14", "20:00")).toBe(
      "https://x/disk/20263482000/{z}/{x}/{-y}.png",
    );
    expect(fillTimeTokens(DAY_NUMBER, "2026-01-05", "03:10")).toContain("/20260050310/");
  });
  it("handles leap-year day numbers", () => {
    expect(fillTimeTokens("{DOY}", "2028-12-31")).toBe("366");
    expect(fillTimeTokens("{DOY}", "2027-12-31")).toBe("365");
  });
  it("distinguishes {MM} from {mm}", () => {
    expect(fillTimeTokens("{MM}-{mm}", "2026-03-04", "07:20")).toBe("03-20");
  });
});

describe("fillTileTokens", () => {
  it("row_col from the top, level as on disk", () => {
    expect(fillTileTokens("{z}/{y}_{x}.png", { z: 5, x: 17, y: 9 }, 32)).toBe("5/9_17.png");
  });
  it("level+1 on disk and TMS-flipped row", () => {
    // OL zoom 3 has 8 rows; row 2 from the top is row 5 from the bottom; disk level is 4.
    expect(fillTileTokens("{z}/{x}/{-y}.png", { z: 3, x: 2, y: 2 }, 8, 1)).toBe("4/2/5.png");
    expect(fillTileTokens("{z}/{x}/{-y}.png", { z: 0, x: 1, y: 0 }, 1, 1)).toBe("1/1/0.png");
  });
});

describe("gridResolutions", () => {
  it("halves per level from one root tile of the extent height", () => {
    expect(gridResolutions(180, 512, 3)).toEqual([0.3515625, 0.17578125, 0.087890625]);
    expect(gridResolutions(180, 256, 2)[0]).toBe(0.703125);
  });
});

describe("snapTime", () => {
  it("snaps down to the step", () => {
    expect(snapTime("12:07", 10)).toBe("12:00");
    expect(snapTime("23:59", 10)).toBe("23:50");
    expect(snapTime("12:07", 60)).toBe("12:00");
  });
});
