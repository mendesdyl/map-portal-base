import { describe, expect, it } from "vitest";
import { overlayUrls } from "./datedUrl";
import { dayWindow } from "./window";

const src = {
  url: "https://h/kml/{YYYYMMDD}_track.kml",
  todayUrl: "https://h/kml/today_track.kml",
};

describe("datedUrl", () => {
  it("uses the dated file for past dates", () => {
    expect(overlayUrls(src, dayWindow("2026-12-09"), "2026-12-14", 1)).toEqual([
      "https://h/kml/20261209_track.kml",
    ]);
  });
  it("tries the cache-busted today file first for today, then the dated file", () => {
    expect(overlayUrls(src, dayWindow("2026-12-14"), "2026-12-14", 77)).toEqual([
      "https://h/kml/today_track.kml?dummy=77",
      "https://h/kml/20261214_track.kml",
    ]);
  });
  it("asks the today file only for today alone", () => {
    const week = { ...src, url: "https://h/kml/{start:YYYYMMDD}-{YYYYMMDD}.kml" };
    expect(overlayUrls(week, dayWindow("2026-12-14", 7), "2026-12-14", 1)).toEqual([
      "https://h/kml/20261208-20261214.kml",
    ]);
  });
  it("leaves static URLs alone", () => {
    expect(overlayUrls({ url: "https://h/x.kmz" }, dayWindow("2026-12-14"), "2026-12-14", 1)).toEqual([
      "https://h/x.kmz",
    ]);
  });
});
