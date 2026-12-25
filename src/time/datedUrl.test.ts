import { describe, expect, it } from "vitest";
import { fillDateTokens, isDated, overlayUrls } from "./datedUrl";

const src = {
  url: "https://h/kml/{YYYYMMDD}_track.kml",
  todayUrl: "https://h/kml/today_track.kml",
};

describe("datedUrl", () => {
  it("fills the date tokens", () => {
    expect(fillDateTokens("https://h/{YYYY}/{JJJ}/{MM}{DD}.kml", "2026-02-03")).toBe(
      "https://h/2026/034/0203.kml",
    );
    expect(fillDateTokens(src.url, "2026-12-09")).toBe("https://h/kml/20261209_track.kml");
  });
  it("detects static URLs", () => {
    expect(isDated(src.url)).toBe(true);
    expect(isDated("https://h/LME_overlay.kmz")).toBe(false);
  });
  it("uses the dated file for past dates", () => {
    expect(overlayUrls(src, "2026-12-09", "2026-12-14", 1)).toEqual(["https://h/kml/20261209_track.kml"]);
  });
  it("tries the cache-busted today file first for today, then the dated file", () => {
    expect(overlayUrls(src, "2026-12-14", "2026-12-14", 77)).toEqual([
      "https://h/kml/today_track.kml?dummy=77",
      "https://h/kml/20261214_track.kml",
    ]);
  });
  it("leaves static URLs alone", () => {
    expect(overlayUrls({ url: "https://h/x.kmz" }, "2026-12-14", "2026-12-14", 1)).toEqual([
      "https://h/x.kmz",
    ]);
  });
});
