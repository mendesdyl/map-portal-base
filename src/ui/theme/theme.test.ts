// The rules of the theme, read from the source: colours and durations come from tokens.css, and the layout follows
// the portal's box and not the window.
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const SRC = new URL("../../", import.meta.url);
const files = readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .filter((f) => /^(ui\/.*\.ts|theme\.css)$/.test(f) && !f.endsWith(".test.ts"))
  .sort();
const text = (file: string) =>
  readFileSync(new URL(file, SRC), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, " "))
    .replace(/(^|\s)\/\/.*$/gm, "$1");

/** "file:line: the text" of every match in the source, comments left out. */
const find = (pattern: RegExp, but: (file: string, line: string) => boolean = () => false) =>
  files.flatMap((file) =>
    text(file)
      .split("\n")
      .flatMap((line, i) =>
        pattern.test(line) && !but(file, line) ? [`${file}:${i + 1}: ${line.trim()}`] : [],
      ),
  );

describe("the theme", () => {
  it("reads the components", () => {
    expect(files.length).toBeGreaterThan(40);
    expect(find(/var\(--mp-fg\)/).length).toBeGreaterThan(5);
  });

  it("has every colour in tokens.css", () => {
    const colour =
      /#[0-9a-f]{3,8}\b(?!["'`]?\s*\))|\b(rgba?|hsla?|oklch|oklab|lab|lch)\(|light-dark\(|:\s*(white|black|red|gr[ae]y)\b/i;
    // Colours of data, not of the interface: palettes and what a colour picker starts from. A mask has no colour.
    const data = (file: string, line: string) =>
      file === "ui/tools/paletteBar.ts" || /mask|^\s*#000 calc/.test(line);
    expect(find(colour, data)).toEqual([]);
  });

  it("uses only tokens that exist", () => {
    const tokens = readFileSync(new URL("tokens.css", import.meta.url), "utf8");
    const known = new Set([...tokens.matchAll(/(--mp-[\w-]+)\s*:/g)].map((m) => m[1]));
    const used = files.flatMap((f) =>
      [...text(f).matchAll(/var\((--mp-[\w-]+)/g)].map((m) => `${m[1]} in ${f}`),
    );
    const set = files.flatMap((f) => [...text(f).matchAll(/(--mp-[\w-]+)["'`]?\s*[:,]/g)].map((m) => m[1]));
    expect(used.filter((u) => !known.has(u.split(" ")[0]) && !set.includes(u.split(" ")[0]))).toEqual([]);
  });

  it("follows the portal's box, not the window", () => {
    expect(find(/@media[^{]*\b(width|height|orientation)\b/)).toEqual([]);
    // A modal dialog and a popover lie over the whole page, whatever the portal's size.
    const topLayer = (file: string) => /infoDialog|mp-key-dialog|mp-data-menu|mp-date-tag/.test(file);
    expect(find(/\d(vw|vh|dvh|svh|lvh|dvw|vi|vb|vmin|vmax)\b/, topLayer)).toEqual([]);
  });

  it("stops every movement with --mp-motion", () => {
    const moves = /\b(transition|animation)(-duration)?:/;
    const still = (_: string, line: string) => /var\(--mp-motion\)|:\s*none|:\s*$|:\s*0s/.test(line);
    expect(find(moves, still)).toEqual([]);
  });

  it("puts no glass inside glass", () => {
    // A blur of a blur costs twice and shows nothing: only the shared style may ask for one.
    expect(
      find(/backdrop-filter\s*:/, (file) => file === "ui/theme/glass.ts" || file === "theme.css"),
    ).toEqual([]);
  });

  it("leaves the page round a portal alone", () => {
    expect(text("theme.css")).not.toMatch(/(^|[\s,}])(html|body|:root|\*)\s*[,{]/);
  });
});
