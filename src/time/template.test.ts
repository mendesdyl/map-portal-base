import { describe, expect, it } from "vitest";
import { fillTileTokens, fillTimeTokens, gridResolutions, hasTimeTokens, usesWindow } from "./template";
import { dayWindow, minuteWindow } from "./window";

const COMPACT = "https://x/truecolor/{YYYY}/{YYYYMMDD}/{z}/{y}_{x}.png";
const DAY_NUMBER = "https://x/disk/{YYYY}{DOY}{HH}{mm}/{z}/{x}/{-y}.png";

describe("fillTimeTokens", () => {
  const noon = minuteWindow("2026-12-14T12:00Z", 1440);
  it("fills the year and compact date, leaving tile tokens", () => {
    expect(fillTimeTokens(COMPACT, dayWindow("2026-12-12"))).toBe(
      "https://x/truecolor/2026/20261212/{z}/{y}_{x}.png",
    );
  });
  it("fills day of year, hour and minute", () => {
    expect(fillTimeTokens(DAY_NUMBER, minuteWindow("2026-12-14T20:00Z"))).toBe(
      "https://x/disk/20263482000/{z}/{x}/{-y}.png",
    );
    expect(fillTimeTokens(DAY_NUMBER, minuteWindow("2026-01-05T03:10Z"))).toContain("/20260050310/");
    expect(fillTimeTokens("{JJJ} {HH}{mm}", dayWindow("2026-02-03"))).toBe("034 0000");
  });
  it("handles leap-year day numbers", () => {
    expect(fillTimeTokens("{DOY}", dayWindow("2028-12-31"))).toBe("366");
    expect(fillTimeTokens("{DOY}", dayWindow("2027-12-31"))).toBe("365");
  });
  it("distinguishes {MM} from {mm}", () => {
    expect(fillTimeTokens("{MM}-{mm}", minuteWindow("2026-03-04T07:20Z"))).toBe("03-20");
  });
  it("means the end of the window without a prefix", () => {
    expect(fillTimeTokens("{YYYYMMDD}", dayWindow("2027-01-03", 7))).toBe("20270103");
    expect(fillTimeTokens("{end:YYYYMMDD}T{end:HH}", noon)).toBe("20261214T12");
  });
  it("fills the start, the end and the length of days", () => {
    const w = dayWindow("2027-01-03", 7);
    expect(fillTimeTokens("{start}/{end}/{days}/{minutes}", w)).toBe("2026-12-28/2027-01-03/7/10080");
    expect(fillTimeTokens("{start:YYYY}{start:DOY} {start:HH}:{start:mm}", w)).toBe("2026362 00:00");
  });
  it("fills the start, the end and the length of minutes", () => {
    expect(fillTimeTokens("{start}/{end}/{days}/{minutes}", noon)).toBe(
      "2026-12-13T12:00Z/2026-12-14T12:00Z/1/1440",
    );
    expect(fillTimeTokens("{start:YYYYMMDD}{start:HH}{start:mm}", noon)).toBe("202612131200");
  });
  it("can take the tokens without a prefix from what a layer shows", () => {
    const shown = minuteWindow("2026-12-14T18:30Z");
    expect(fillTimeTokens("{DD}T{HH}{mm} {start}..{end}", dayWindow("2026-12-14", 3), shown)).toBe(
      "14T1830 2026-12-12..2026-12-14",
    );
  });
  it("leaves what it does not know alone", () => {
    expect(fillTimeTokens("{key} {start:days} {end:} {yyyy}", noon)).toBe("{key} {start:days} {end:} {yyyy}");
  });
});

describe("what an address asks for", () => {
  it("tells dated ones from static ones", () => {
    expect([COMPACT, "a?t={start}", "a?t={end:HH}", "{days}"].map(hasTimeTokens)).toEqual([
      true,
      true,
      true,
      true,
    ]);
    expect(["https://h/x.kmz", "{z}/{x}/{-y}", "{key}"].map(hasTimeTokens)).toEqual([false, false, false]);
  });
  it("tells those that need a whole window from those that need its end", () => {
    expect(["{start}", "{start:YYYY}", "{days}", "{minutes}"].map(usesWindow)).toEqual([
      true,
      true,
      true,
      true,
    ]);
    expect(["{end}", "{end:YYYY}", "{YYYY}", "{key}"].map(usesWindow)).toEqual([false, false, false, false]);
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
