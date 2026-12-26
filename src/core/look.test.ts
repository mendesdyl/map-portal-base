import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ACCENTS } from "../../e2e/fixtures/accents";
import { BEHIND, contrast, lookTokens, over, parseHex, shades, textOn } from "./look";

const css = readFileSync("src/ui/theme/tokens.css", "utf8");
const tokenOf = (name: string) => new RegExp(`^  --mp-${name}: (.+);`, "m").exec(css)?.[1];

describe("textOn", () => {
  it("picks black or white with at least 4.5:1 on every fill", () => {
    expect(textOn("#ffffff")).toBe("#000000");
    expect(textOn("#000000")).toBe("#ffffff");
    for (let i = 0; i < 4096; i += 7) {
      const fill = `#${[...i.toString(16).padStart(3, "0")].map((c) => c + c).join("")}`;
      expect(contrast(parseHex(fill), parseHex(textOn(fill))), fill).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe("shades of an accent", () => {
  const some = Object.entries({
    ...ACCENTS,
    red: "#e4002b",
    green: "#00a651",
    white: "#ffffff",
    black: "#000000",
  });
  for (const side of ["light", "dark"] as const)
    for (const [name, accent] of some)
      it(`can be read on the greyest glass: ${name}, ${side}`, () => {
        const { ink, mark, row } = shades(side, accent);
        const [text, card] = [parseHex(BEHIND[side].text), parseHex(BEHIND[side].card)];
        const chosen = over(text, parseHex(accent), row);
        expect(contrast(parseHex(ink), text), "links").toBeGreaterThanOrEqual(4.5);
        for (const behind of [text, chosen, card])
          expect(contrast(parseHex(mark), behind), "icons and controls").toBeGreaterThanOrEqual(3);
        const fg = parseHex(side === "light" ? "#16181d" : "#ffffff");
        expect(contrast(fg, chosen), "text on a chosen row").toBeGreaterThanOrEqual(4.5);
        expect(row).toBeGreaterThan(0.02); // and the row can be told from the others
      });
  it("are the accent itself where that can be read", () => {
    expect(shades("light", "#050510")).toMatchObject({ ink: "#050510", mark: "#050510" });
    expect(shades("dark", "#fdf6e3")).toMatchObject({ ink: "#fdf6e3", mark: "#fdf6e3" });
  });
  it("keep the hue of an accent that cannot", () => {
    const [r, g, b] = parseHex(shades("light", "#ff9f45").ink);
    expect(r > g && g > b).toBe(true);
  });
});

describe("lookTokens", () => {
  it("sets nothing for a portal that keeps the base's look", () => {
    expect(lookTokens(undefined)).toEqual({});
    expect(lookTokens({})).toEqual({});
  });
  it("sets the accent with its shades and the text on it, and the tint, for each theme that names one", () => {
    const tokens = lookTokens({ accent: { light: "#8a3b00", dark: "#ffb469" }, tint: { dark: "#101820" } });
    expect(tokens).toMatchObject({
      "--mp-accent-light": "#8a3b00",
      "--mp-on-accent-light": "#ffffff",
      "--mp-accent-dark": "#ffb469",
      "--mp-on-accent-dark": "#000000",
      "--mp-tint-dark": "#101820",
    });
    expect(Object.keys(tokens)).toHaveLength(11);
  });
  it("skips what is not a colour", () => {
    expect(lookTokens({ accent: { light: "red;}", dark: "#fff" }, tint: { light: 7 as never } })).toEqual({});
  });
  it("gives the base's own accent the shades that tokens.css has for it", () => {
    const accent = { light: tokenOf("accent-light")!, dark: tokenOf("accent-dark")! };
    for (const [name, value] of Object.entries(lookTokens({ accent })))
      if (!name.startsWith("--mp-on-")) expect(tokenOf(name.slice(5)), name).toBe(value);
  });
});
