// Reads a screenshot (PNG, 8 bit, RGB or RGBA) and does the sums of WCAG on its pixels. Node only.
import { inflateSync } from "node:zlib";

export interface Pixels {
  width: number;
  height: number;
  /** r, g, b for each pixel. */
  rgb: Uint8Array;
}

export function readPng(file: Buffer): Pixels {
  const width = file.readUInt32BE(16);
  const height = file.readUInt32BE(20);
  const depth = file[24];
  const type = file[25];
  if (depth !== 8 || (type !== 2 && type !== 6) || file[28])
    throw new Error(`PNG of depth ${depth}, type ${type}: only plain 8-bit RGB(A) is read here`);
  const bytes = type === 6 ? 4 : 3;
  const parts: Buffer[] = [];
  for (let at = 8; at < file.length;) {
    const length = file.readUInt32BE(at);
    if (file.toString("latin1", at + 4, at + 8) === "IDAT")
      parts.push(file.subarray(at + 8, at + 8 + length));
    at += length + 12;
  }
  const raw = inflateSync(Buffer.concat(parts));
  const stride = width * bytes;
  const rgb = new Uint8Array(width * height * 3);
  let above = new Uint8Array(stride);
  let row = new Uint8Array(stride);
  for (let y = 0, from = 0, to = 0; y < height; y++) {
    const filter = raw[from++]!;
    for (let i = 0; i < stride; i++) {
      const left = i >= bytes ? row[i - bytes]! : 0;
      const up = above[i]!;
      let guess = 0;
      if (filter === 1) guess = left;
      else if (filter === 2) guess = up;
      else if (filter === 3) guess = (left + up) >> 1;
      else if (filter === 4) {
        const corner = i >= bytes ? above[i - bytes]! : 0;
        const p = left + up - corner;
        const [a, b, c] = [Math.abs(p - left), Math.abs(p - up), Math.abs(p - corner)];
        guess = a <= b && a <= c ? left : b <= c ? up : corner;
      }
      row[i] = raw[from++]! + guess;
    }
    for (let i = 0; i < stride; i += bytes) {
      rgb[to++] = row[i]!;
      rgb[to++] = row[i + 1]!;
      rgb[to++] = row[i + 2]!;
    }
    [above, row] = [row, above];
  }
  return { width, height, rgb };
}

const LINEAR = Float64Array.from({ length: 256 }, (_, i) =>
  i / 255 <= 0.04045 ? i / 255 / 12.92 : ((i / 255 + 0.055) / 1.055) ** 2.4,
);
const luminanceAt = ({ rgb }: Pixels, i: number) =>
  0.2126 * LINEAR[rgb[i]!]! + 0.7152 * LINEAR[rgb[i + 1]!]! + 0.0722 * LINEAR[rgb[i + 2]!]!;
const ratio = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Every pixel of `box` (CSS px, at `scale` device px each) that the two pictures do not share. */
function* changed(on: Pixels, off: Pixels, box: Box, scale: number) {
  const x1 = Math.min(on.width, Math.ceil((box.x + box.width) * scale));
  const y1 = Math.min(on.height, Math.ceil((box.y + box.height) * scale));
  for (let y = Math.max(0, Math.floor(box.y * scale)); y < y1; y++)
    for (let x = Math.max(0, Math.floor(box.x * scale)); x < x1; x++) {
      const i = (y * on.width + x) * 3;
      const by =
        Math.abs(on.rgb[i]! - off.rgb[i]!) +
        Math.abs(on.rgb[i + 1]! - off.rgb[i + 1]!) +
        Math.abs(on.rgb[i + 2]! - off.rgb[i + 2]!);
      if (by > 6) yield { i, x, y, by };
    }
}

/**
 * The lowest contrast of what is drawn in `on` and not in `off` (a line of text, an icon) with what lies behind it.
 * Its colour is that of its most solid pixel, since the soft edges of letters are mixtures; the background is
 * looked up behind each pixel that it covers for at least half. null: nothing is drawn there.
 */
export function inkContrast(on: Pixels, off: Pixels, box: Box, scale: number): number | null {
  const ink = [...changed(on, off, box, scale)];
  if (ink.length < 6) return null;
  const solid = ink.reduce((a, b) => (b.by > a.by ? b : a)).i;
  const colour = luminanceAt(on, solid);
  const toSolid = (from: Pixels, i: number) =>
    Math.abs(from.rgb[i]! - on.rgb[solid]!) +
    Math.abs(from.rgb[i + 1]! - on.rgb[solid + 1]!) +
    Math.abs(from.rgb[i + 2]! - on.rgb[solid + 2]!);
  let least = Infinity;
  for (const { i, by } of ink)
    if (by >= toSolid(off, i) / 2) least = Math.min(least, ratio(colour, luminanceAt(off, i)));
  return least;
}

/**
 * How well a focus ring stands out: its best pixel in each square of 8 CSS px along the ring, and of those the lowest.
 * Squares that hold less than a quarter of a 2 px ring's way through them (the soft end of a curve) do not count.
 * null: there is no ring.
 */
export function ringContrast(on: Pixels, off: Pixels, box: Box, scale: number): number | null {
  const side = 8 * scale;
  const squares = new Map<string, { best: number; pixels: number }>();
  for (const { i, x, y } of changed(on, off, box, scale)) {
    const key = `${Math.floor(x / side)},${Math.floor(y / side)}`;
    const square = squares.get(key) ?? { best: 0, pixels: 0 };
    squares.set(key, square);
    square.pixels++;
    square.best = Math.max(square.best, ratio(luminanceAt(on, i), luminanceAt(off, i)));
  }
  const ring = [...squares.values()].filter((s) => s.pixels >= (side * 2 * scale) / 4);
  return ring.length ? Math.min(...ring.map((s) => s.best)) : null;
}
