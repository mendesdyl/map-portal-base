// Repainting pixels of services whose PNGs we can read (no OpenLayers, no DOM): pixel -> value in the
// layer's units -> the layer's own colour. The colouring map servers use: palette stops interpolated into
// a number of colour bands over the colour range (linear or log), below/above-range modes and the crop window.
import type { Crop } from "../core/crop";
import type { OutsideRange, ScaleType } from "../core/types";

/** Colour bands of a layer whose config names no `style.bands`. */
export const DEFAULT_BANDS = 215;

export interface PaintStyle {
  /** "#rrggbb", low to high (palettes.json `stops`). */
  stops: readonly string[];
  range: [number, number];
  scale: ScaleType;
  bands?: number;
  crop?: Crop | null;
  outside: OutsideRange;
}

/** Pixels are handled as 32-bit words in the platform's byte order; all browsers we target are little-endian. */
export const packRgba = (r: number, g: number, b: number, a: number): number =>
  ((a << 24) | (b << 16) | (g << 8) | r) >>> 0;

type Rgb = readonly [number, number, number];

const TRANSPARENT = 0;
const BLACK = packRgba(0, 0, 0, 255);

/** The N band colours, the palette interpolated linearly in sRGB. */
export function bandColours(stops: readonly string[], bands: number): Uint32Array {
  const rgb = stops.map((c) => {
    const n = parseInt(c.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255] as Rgb;
  });
  const n = Math.max(1, Math.floor(bands));
  const out = new Uint32Array(n);
  if (rgb.length === 0) return out;
  for (let i = 0; i < n; i++) {
    const x = (n === 1 ? 0 : i / (n - 1)) * (rgb.length - 1);
    const k = Math.min(Math.max(rgb.length - 2, 0), Math.floor(x));
    const a = rgb[k] as Rgb;
    const b = rgb[k + 1] ?? a;
    const f = x - k;
    const mix = (j: 0 | 1 | 2) => Math.round(a[j] + (b[j] - a[j]) * f);
    out[i] = packRgba(mix(0), mix(1), mix(2), 255);
  }
  return out;
}

/** The colour (packed RGBA) of a value in layer units; NaN (no data) is transparent. */
export function colourer(style: PaintStyle): (value: number) => number {
  const lut = bandColours(style.stops, style.bands ?? DEFAULT_BANDS);
  const n = lut.length;
  const [lo, hi] = style.range;
  const log = style.scale === "log" && lo > 0 && hi > 0;
  const a = log ? Math.log(lo) : lo;
  const span = (log ? Math.log(hi) : hi) - a;
  // Grey-ramp decoding lands a hair either side of the ends it was built to hit exactly.
  const eps = Math.abs(hi - lo) * 1e-6;
  const side = (mode: OutsideRange["below"], end: number) =>
    mode === "extend" ? end : mode === "transparent" ? TRANSPARENT : BLACK;
  const below = side(style.outside.below, lut[0] as number);
  const above = side(style.outside.above, lut[n - 1] as number);
  const crop = style.crop;
  return (v) => {
    if (Number.isNaN(v)) return TRANSPARENT;
    if (crop && (v < crop[0] - eps || v > crop[1] + eps)) return TRANSPARENT;
    if (v < lo - eps) return below;
    if (v > hi + eps) return above;
    const t = span > 0 ? ((log ? Math.log(v) : v) - a) / span : 0;
    return lut[Math.max(0, Math.min(n - 1, Math.floor(t * n)))] as number;
  };
}

/** Value in layer units of an opaque pixel colour, or NaN for no data. */
export type PixelDecoder = (r: number, g: number, b: number) => number;

/** Replace each pixel of `rgba` by the colour of its value. Each distinct colour is decoded once. */
export function repaint(rgba: Uint8ClampedArray, decode: PixelDecoder, colour: (v: number) => number): void {
  const px = new Uint32Array(rgba.buffer, rgba.byteOffset, rgba.length >> 2);
  const seen = new Map<number, number>();
  let last = -1;
  let lastOut = 0;
  for (let i = 0; i < px.length; i++) {
    const p = px[i] as number;
    if (p === last) {
      px[i] = lastOut;
      continue;
    }
    let out = seen.get(p);
    if (out === undefined) {
      // Less than half opaque counts as no data.
      out = p >>> 24 < 128 ? TRANSPARENT : colour(decode(p & 255, (p >>> 8) & 255, (p >>> 16) & 255));
      seen.set(p, out);
    }
    last = p;
    lastOut = out;
    px[i] = out;
  }
}
