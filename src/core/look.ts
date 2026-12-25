// A portal's own colours, from app.json `ui.look`, as the tokens that take them (src/ui/theme/tokens.css). No DOM.
import type { LookConfig } from "./types";

/** WCAG relative luminance of "#rrggbb". */
export function luminance(hex: string): number {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Black or white, whichever is easier to read on `fill`: one of them always has at least 4.5:1. */
export const textOn = (fill: string): string => {
  const l = luminance(fill);
  return 1.05 / (l + 0.05) > (l + 0.05) / 0.05 ? "#ffffff" : "#000000";
};

const isHex = (v: unknown): v is string => typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v);

/** Custom properties for the portal's element. What the config leaves out keeps the base's own value. */
export function lookTokens(look: LookConfig | undefined): Record<string, string> {
  const tokens: Record<string, string> = {};
  for (const side of ["light", "dark"] as const) {
    const accent = look?.accent?.[side];
    if (isHex(accent)) {
      tokens[`--mp-accent-${side}`] = accent;
      tokens[`--mp-on-accent-${side}`] = textOn(accent);
    }
    const tint = look?.tint?.[side];
    if (isHex(tint)) tokens[`--mp-tint-${side}`] = tint;
  }
  return tokens;
}
