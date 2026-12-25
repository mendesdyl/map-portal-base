import { describe, expect, it } from "vitest";
import { lookTokens, luminance, textOn } from "./look";

describe("textOn", () => {
  it("picks black or white with at least 4.5:1 on every fill", () => {
    expect(textOn("#ffffff")).toBe("#000000");
    expect(textOn("#000000")).toBe("#ffffff");
    for (let i = 0; i < 4096; i += 7) {
      const fill = `#${[...i.toString(16).padStart(3, "0")].map((c) => c + c).join("")}`;
      const [a, b] = [luminance(fill), luminance(textOn(fill))].sort((x, y) => y - x) as [number, number];
      expect((a + 0.05) / (b + 0.05), fill).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe("lookTokens", () => {
  it("sets nothing for a portal that keeps the base's look", () => {
    expect(lookTokens(undefined)).toEqual({});
    expect(lookTokens({})).toEqual({});
  });
  it("sets the accent with the text on it, and the tint, for each theme that names one", () => {
    expect(lookTokens({ accent: { light: "#8a3b00", dark: "#ffb469" }, tint: { dark: "#101820" } })).toEqual({
      "--mp-accent-light": "#8a3b00",
      "--mp-on-accent-light": "#ffffff",
      "--mp-accent-dark": "#ffb469",
      "--mp-on-accent-dark": "#000000",
      "--mp-tint-dark": "#101820",
    });
  });
  it("skips what is not a colour", () => {
    expect(lookTokens({ accent: { light: "red;}", dark: "#fff" }, tint: { light: 7 as never } })).toEqual({});
  });
});
