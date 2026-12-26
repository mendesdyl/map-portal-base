// Pure maths for the layer-list colour bar (no Lit, no DOM): palette colour stops, a CSS gradient
// (smooth or in discrete colour bands), nice tick positions for linear and log scales, and label text.
import { cropValueAt, rangeFraction, type Crop } from "../../core/crop";
import type { PaletteConfig, ScaleType, UnitsConfig } from "../../core/types";

/** From this many bands up the bar is drawn as a smooth gradient (the steps are invisible). */
/** What map servers paint outside a colour range unless told otherwise. */
export const SERVER_COLOUR = "#000000";
export const SMOOTH_BANDS = 64;

export interface Tick {
  /** Position along the bar, 0 (minimum) to 1 (maximum). */
  pos: number;
  label: string;
}

export interface PaletteBarModel {
  /** CSS `background-image` for the bar. */
  gradient: string;
  ticks: Tick[];
  minLabel: string;
  maxLabel: string;
  /** Display units ("K", "°C", "m s⁻¹"), or "". */
  units: string;
  /** Full name of the units for the tooltip, or undefined when there is none worth showing. */
  unitsName: string | undefined;
  ariaLabel: string;
}

export interface PaletteBarInput {
  palette: PaletteConfig | undefined;
  range: [number, number];
  scale: ScaleType;
  units?: string;
  /** Units glossary (`config.units`), for the full name in the tooltip and the accessible name. */
  glossary?: UnitsConfig;
  /** NUMCOLORBANDS of the layer, if it sets one. */
  bands?: number;
  /**
   * Crop window inside `range`: the bar then shows only that part of the palette (the colours the
   * full scale gives there), labelled with the window's bounds. Ignored when it is not inside the range.
   */
  crop?: Crop | null;
}

/** Samples along a cropped bar; each is a flat colour, so the bar is smooth to the eye and bands stay hard. */
export const CROP_SAMPLES = 48;

/**
 * CSS gradient for the part of the palette that a crop window shows. Colours are those of the full
 * colour range at the window's values (on the right scale, so a log layer is correct), quantised into
 * the layer's colour bands when it has few.
 */
export function croppedGradientCss(
  colors: string[],
  crop: Crop,
  range: [number, number],
  scale: ScaleType,
  bands?: number,
): string {
  if (colors.length === 0) return "none";
  const n = bands !== undefined && Number.isFinite(bands) ? Math.floor(bands) : 0;
  const parts: string[] = [];
  const stops = CROP_SAMPLES;
  for (let i = 0; i < stops; i++) {
    const v = cropValueAt(crop, (i + 0.5) / stops, scale);
    let t = rangeFraction(v, range, scale);
    if (n >= 2 && n < SMOOTH_BANDS) t = (Math.min(n - 1, Math.floor(t * n)) + 0.5) / n;
    const c = colorAt(colors, t);
    parts.push(`${c} ${((i / stops) * 100).toFixed(3)}%`, `${c} ${(((i + 1) / stops) * 100).toFixed(3)}%`);
  }
  return `linear-gradient(90deg, ${parts.join(", ")})`;
}

/** Colours low → high: the sampled server palette, else the approximate swatch. */
export function paletteColors(p: PaletteConfig | undefined): string[] {
  if (!p) return [];
  return p.stops && p.stops.length >= 2 ? p.stops : p.swatch;
}

type Rgb = [number, number, number];

function parseHex(c: string): Rgb {
  const n = parseInt(c.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const toHex = (c: Rgb): string => `#${c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;

/** Colour at t (0..1) along evenly spaced stops, interpolated linearly in sRGB. */
export function colorAt(colors: string[], t: number): string {
  if (colors.length === 0) return SERVER_COLOUR;
  if (colors.length === 1) return colors[0] as string;
  const x = Math.min(1, Math.max(0, t)) * (colors.length - 1);
  const i = Math.min(colors.length - 2, Math.floor(x));
  const a = parseHex(colors[i] as string);
  const b = parseHex(colors[i + 1] as string);
  const f = x - i;
  return toHex([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f]);
}

/**
 * CSS gradient from low (left) to high (right). With a small band count (e.g. the 2 colours of a
 * class map) the bar is hard-edged bands, each in the colour at the band's centre.
 */
export function gradientCss(colors: string[], bands?: number): string {
  if (colors.length === 0) return "none";
  const n = bands !== undefined && Number.isFinite(bands) ? Math.floor(bands) : 0;
  if (n >= 2 && n < SMOOTH_BANDS) {
    const parts: string[] = [];
    for (let i = 0; i < n; i++) {
      const c = colorAt(colors, (i + 0.5) / n);
      parts.push(`${c} ${((i / n) * 100).toFixed(3)}%`, `${c} ${(((i + 1) / n) * 100).toFixed(3)}%`);
    }
    return `linear-gradient(90deg, ${parts.join(", ")})`;
  }
  if (colors.length === 1) return `linear-gradient(90deg, ${colors[0]}, ${colors[0]})`;
  return `linear-gradient(90deg, ${colors.join(", ")})`;
}

/** Round a step up to 1, 2, 2.5 or 5 times a power of ten (the first at or above `raw`). */
function niceStep(raw: number): number {
  const exp = Math.floor(Math.log10(raw));
  const f = raw / 10 ** exp;
  const m = f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10;
  return m * 10 ** exp;
}

/** Linear tick values inside [min, max], at most about `count` of them, on round numbers. */
export function linearTicks(min: number, max: number, count = 4): number[] {
  if (!(max > min) || count < 1) return [];
  const step = niceStep((max - min) / count);
  const first = Math.ceil(min / step - 1e-9);
  const out: number[] = [];
  for (let k = first; k * step <= max + step * 1e-9; k++) out.push(Number((k * step).toPrecision(12)));
  return out;
}

/** Log tick values inside [min, max]: powers of ten, plus 2 and 5 times them when that leaves under 3. */
export function logTicks(min: number, max: number): number[] {
  if (!(min > 0) || !(max > min)) return [];
  const lo = Math.floor(Math.log10(min) - 1e-9);
  const hi = Math.ceil(Math.log10(max) + 1e-9);
  const inside = (mults: number[]): number[] => {
    const out: number[] = [];
    for (let e = lo; e <= hi; e++)
      for (const m of mults) {
        const v = Number((m * 10 ** e).toPrecision(12));
        if (v >= min * (1 - 1e-9) && v <= max * (1 + 1e-9)) out.push(v);
      }
    return out;
  };
  const decades = inside([1]);
  return decades.length >= 3 ? decades : inside([1, 2, 5]);
}

/** Position 0..1 of a value on the bar. A log scale needs a positive minimum (else it is linear). */
export function tickPosition(v: number, min: number, max: number, scale: ScaleType): number {
  if (max === min) return 0;
  const t =
    scale === "log" && min > 0
      ? (Math.log10(v) - Math.log10(min)) / (Math.log10(max) - Math.log10(min))
      : (v - min) / (max - min);
  return Math.min(1, Math.max(0, t));
}

/** Digits after the point that a tick step needs (0.25 → 2, 5 → 0). */
function decimalsFor(step: number): number {
  let d = 0;
  while (d < 6 && Math.abs(Math.round(step * 10 ** d) - step * 10 ** d) > 1e-9) d++;
  return d;
}

/** A number for a label: at most 4 significant digits, no trailing zeros, exponent when tiny or huge. */
export function formatValue(v: number): string {
  if (v === 0) return "0";
  const a = Math.abs(v);
  if (a >= 1e6 || a < 1e-3)
    return Number(v.toPrecision(3))
      .toExponential()
      .replace("e+", "e")
      .replace(/\.?0+e/, "e");
  return String(Number(v.toPrecision(4)));
}

/** A tick value with the digits its spacing calls for (so 0.25 steps read 0.25, 0.5, 0.75). */
export function formatTick(v: number, step: number): string {
  const a = Math.abs(v);
  if (a >= 1e6 || (a > 0 && a < 1e-3)) return formatValue(v);
  const t = v.toFixed(decimalsFor(step));
  return t.includes(".") ? t.replace(/\.?0+$/, "") : t;
}

const SUPERSCRIPT: Readonly<Record<string, string>> = {
  "-": "⁻",
  "0": "⁰",
  "1": "¹",
  "2": "²",
  "3": "³",
  "4": "⁴",
  "5": "⁵",
  "6": "⁶",
  "7": "⁷",
  "8": "⁸",
  "9": "⁹",
};

const UNIT_ALIASES: Readonly<Record<string, string>> = {
  kelvin: "K",
  k: "K",
  "degrees celsius": "°C",
  "degrees c": "°C",
  "deg c": "°C",
  meters: "m",
  meter: "m",
  probability: "probability",
};

/** Short display units: Kelvin → K, degrees Celsius → °C, "m^-1" / "m-1" → "m⁻¹", "um" → "µm". */
export function formatUnits(units: string | undefined): string {
  const u = (units ?? "").trim();
  if (!u) return "";
  const alias = UNIT_ALIASES[u.toLowerCase()];
  if (alias) return alias;
  return u
    .replace(/\^(-?\d+)/g, (_, e: string) => [...e].map((c) => SUPERSCRIPT[c] ?? c).join(""))
    .replace(
      /([A-Za-z])(-\d+)\b/g,
      (_, b: string, e: string) => b + [...e].map((c) => SUPERSCRIPT[c] ?? c).join(""),
    )
    .replace(/\bum\b/g, "µm");
}

/**
 * Full name of a raw `style.units` string from the glossary ("Kelvin" → "kelvin"), or undefined when the
 * glossary has no entry or the short text we show already says the same ("probability").
 */
export function unitFullName(glossary: UnitsConfig | undefined, raw: string | undefined): string | undefined {
  const key = (raw ?? "").trim();
  if (!key) return undefined;
  const name = glossary?.units[key]?.name?.trim();
  if (!name) return undefined;
  return name.toLowerCase() === formatUnits(key).toLowerCase() ? undefined : name;
}

/** Interior ticks too near an end label would overlap it; keep them this far (fraction of the bar) away. */
const END_MARGIN = 0.14;

/** Everything the bar draws: gradient, labelled ticks (ends included) and an accessible name. */
export function buildPaletteBar(input: PaletteBarInput): PaletteBarModel | null {
  const colors = paletteColors(input.palette);
  const cropped =
    input.crop && input.crop[0] >= input.range[0] && input.crop[1] <= input.range[1] ? input.crop : null;
  const [min, max] = cropped ?? input.range;
  if (colors.length === 0 || !Number.isFinite(min) || !Number.isFinite(max) || !(max > min)) return null;
  const logOk = input.scale === "log" && min > 0;
  const scale: ScaleType = logOk ? "log" : "linear";
  const values = logOk ? logTicks(min, max) : linearTicks(min, max);
  const step = values.length > 1 ? Math.abs((values[1] as number) - (values[0] as number)) : max - min;
  const ticks: Tick[] = values
    .map((v) => ({
      pos: tickPosition(v, min, max, scale),
      label: logOk ? formatValue(v) : formatTick(v, step),
    }))
    .filter((t) => t.pos > END_MARGIN && t.pos < 1 - END_MARGIN);
  const units = formatUnits(input.units);
  const unitsName = unitFullName(input.glossary, input.units);
  const minLabel = formatValue(min);
  const maxLabel = formatValue(max);
  return {
    gradient: cropped
      ? croppedGradientCss(
          colors,
          cropped,
          input.range,
          input.scale === "log" && input.range[0] > 0 ? "log" : "linear",
          input.bands,
        )
      : gradientCss(colors, input.bands),
    ticks,
    minLabel,
    maxLabel,
    units,
    unitsName,
    ariaLabel: `Palette${cropped ? " (cropped)" : ""}: ${minLabel} to ${maxLabel}${units ? ` ${unitsName ?? units}` : ""}${logOk ? ", logarithmic scale" : ""}`,
  };
}
