import { describe, expect, it } from "vitest";
import { describeBuild, getBuildInfo, releaseUrl } from "./buildInfo";

describe("buildInfo", () => {
  it("describes each channel", () => {
    expect(describeBuild({ version: "0.1.0", commit: "abc1234", channel: "release" })).toBe(
      "Version 0.1.0 (abc1234)",
    );
    expect(describeBuild({ version: "0.1.0", commit: "abc1234", channel: "next" })).toBe(
      "Preview build of main (abc1234), not a release",
    );
    expect(describeBuild({ version: "0.1.0", commit: "abc1234", channel: "dev" })).toContain(
      "Development build",
    );
  });
  it("finds the release site from the preview base path", () => {
    expect(releaseUrl("/map-portal/next/")).toBe("/map-portal/");
    expect(releaseUrl("/map-portal/")).toBe("/map-portal/");
    expect(releaseUrl("/next/")).toBe("/");
  });
  it("reads the injected globals (vitest uses vite.config.ts define)", () => {
    expect(getBuildInfo().version).toMatch(/^\d+\.\d+\.\d+/);
    expect(getBuildInfo().channel).toBe("dev");
  });
});
