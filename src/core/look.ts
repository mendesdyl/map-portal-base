// A portal's own colours, from app.json `ui.look`, as the tokens that take them (src/ui/theme/tokens.css). No DOM.
//
// Any accent will do, also one that cannot be read on glass: the accent itself fills buttons, the selected day and
// counts, and for the rest a shade of it is worked out here, darker for the light theme and lighter for the dark one,
// that is as near to it as can be read on the greyest glass there is.
import type { LookConfig } from "./types";

type Side = "light" | "dark";
type Rgb = [number, number, number];

/**
 * The greyest that is ever behind it: over a black map in the light theme and a white one in the dark, with the greyest
 * tints that the schema allows. `text` is behind links and under chosen rows, and `card` behind the controls of a card on a
 * panel. In the light theme both are what is left of them when the tour dims the page.
 * e2e/visual/contrast.spec.ts measures them.
 */
export const BEHIND = {
  light: { text: "#a7a7a8", card: "#a2a2a3" },
  dark: { text: "#5a5a5a", card: "#616161" },
} as const;
/** The text on a chosen row (--mp-fg). */
const TEXT = { light: "#16181d", dark: "#ffffff" } as const;

export const parseHex = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;
const toHex = (c: Rgb): string => `#${c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;

/** WCAG relative luminance. */
function luminance(colour: Rgb): number {
  const [r, g, b] = colour.map((v) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast of two colours, 1 to 21. */
export function contrast(a: Rgb, b: Rgb): number {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/** `share` of a colour laid over another, as the browser does it. */
export const over = (under: Rgb, colour: Rgb, share: number): Rgb =>
  under.map((v, i) => v + ((colour[i] ?? v) - v) * share) as Rgb;

/** Black or white, whichever is easier to read on `fill`: one of them always has at least 4.5:1. */
export const textOn = (fill: string): string =>
  contrast([255, 255, 255], parseHex(fill)) > contrast([0, 0, 0], parseHex(fill)) ? "#ffffff" : "#000000";

/**
 * `share` of a colour, and the rest black or white. On the way to black the white in it goes first: a light orange
 * becomes a deep one and not a brown.
 */
function shade(side: Side, colour: Rgb, share: number): Rgb {
  if (side === "dark") return over([255, 255, 255], colour, share);
  const white = Math.min(...colour) * Math.min(1, 2 * (1 - share));
  return colour.map((v) => (v - white) * share) as Rgb;
}

/** The highest share, in steps of 1%, that `ok` takes; 0 when it takes none. */
function most(from: number, ok: (share: number) => boolean): number {
  for (let share = from; share > 0; share--) if (ok(share / 100)) return share / 100;
  return 0;
}

/**
 * What an accent becomes: `ink` for links (4.5:1), `mark` for icons, sliders and the edge of what it fills (3:1), and
 * how much of it a chosen row takes, on which text is --mp-fg. Each has a little to spare for rounding.
 */
export function shades(side: Side, accent: string): { ink: string; mark: string; row: number } {
  const own = parseHex(accent);
  const [text, card] = [parseHex(BEHIND[side].text), parseHex(BEHIND[side].card)];
  const row = most(20, (s) => contrast(parseHex(TEXT[side]), over(text, own, s)) >= 4.7);
  const chosen = over(text, own, row);
  const nearest = (least: number, behind: Rgb[]) => {
    const share = most(100, (s) => behind.every((b) => contrast(shade(side, own, s), b) >= least));
    return toHex(shade(side, own, share));
  };
  return { ink: nearest(4.6, [text]), mark: nearest(3.1, [text, chosen, card]), row };
}

const isHex = (v: unknown): v is string => typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v);

/** Custom properties for the portal's element. What the config leaves out keeps the base's own value. */
export function lookTokens(look: LookConfig | undefined): Record<string, string> {
  const tokens: Record<string, string> = {};
  for (const side of ["light", "dark"] as const) {
    const accent = look?.accent?.[side];
    if (isHex(accent)) {
      tokens[`--mp-accent-${side}`] = accent;
      tokens[`--mp-on-accent-${side}`] = textOn(accent);
      const { ink, mark, row } = shades(side, accent);
      tokens[`--mp-accent-ink-${side}`] = ink;
      tokens[`--mp-accent-mark-${side}`] = mark;
      tokens[`--mp-accent-row-${side}`] = `${Math.round(row * 100)}%`;
    }
    const tint = look?.tint?.[side];
    if (isHex(tint)) tokens[`--mp-tint-${side}`] = tint;
  }
  return tokens;
}
