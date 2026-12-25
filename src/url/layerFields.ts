// Per-layer URL fields: `l=<id>:<key>=<value>:...`. Each field maps one LayerInstance property to a
// short key; these are the built-in ones. A feature adds its own through PortalApi.urlField and keeps the
// value in `inst.extra`. Keys nobody knows survive round trips through `inst.extra` too.
import { instantAt, timeOf } from "../core/dates";
import { isSubDaily, parseStep, timeTemplate } from "../core/steps";
import type { LayerConfig, LayerInstance, When } from "../core/types";
import { minuteWindow } from "../time/window";
import { decodeWhen, encodeWhen } from "./when";
import { configOutside, decodeOutside, encodeOutside, sameOutside } from "../core/outsideRange";

export interface UrlField {
  key: string;
  /**
   * Value to write, or undefined to omit (e.g. equal to the layer's config default). `when` is the portal's window
   * in the same link; a pinned layer has its own in `inst.when`.
   */
  encode(inst: LayerInstance, cfg: LayerConfig | undefined, when: When): string | undefined;
  /** Patch for the instance (`extra` is merged), or null when the value is invalid (then it's dropped). */
  decode(value: string, cfg: LayerConfig | undefined, when: When): Partial<LayerInstance> | null;
}

const num = (s: string): number | null => (s.trim() !== "" && Number.isFinite(Number(s)) ? Number(s) : null);
/** Compact number: up to 6 significant digits, no trailing zeros. */
export const fmtNum = (n: number): string => String(Number(n.toPrecision(6)));

/** Shows one slot. In old links a pin said only the day, and the time of day came from the portal's `d`. */
function showsSlot(cfg: LayerConfig | undefined): boolean {
  const time = timeTemplate(cfg?.source);
  const step = time && !time.window ? parseStep(time.step) : null;
  return step !== null && isSubDaily(step);
}

export const LAYER_FIELDS: readonly UrlField[] = [
  {
    key: "o",
    encode: (i) => (i.opacity < 1 ? String(Math.round(i.opacity * 100)) : undefined),
    decode: (v) => {
      const n = num(v);
      return n === null ? null : { opacity: Math.min(100, Math.max(0, n)) / 100 };
    },
  },
  {
    key: "h",
    encode: (i) => (i.visible ? undefined : "1"),
    decode: (v) => ({ visible: v !== "1" }),
  },
  {
    key: "p",
    encode: (i, cfg) => (i.palette && i.palette !== cfg?.style?.palette ? i.palette : undefined),
    decode: (v) => (/^[\w.-]+$/.test(v) ? { palette: v } : null),
  },
  {
    key: "r",
    encode: (i, cfg) =>
      i.range && (i.range[0] !== cfg?.style?.min || i.range[1] !== cfg?.style?.max)
        ? `${fmtNum(i.range[0])},${fmtNum(i.range[1])}`
        : undefined,
    decode: (v) => {
      const [a, b] = v.split(",").map(num);
      return a != null && b != null && a < b ? { range: [a, b] } : null;
    },
  },
  {
    key: "s",
    encode: (i, cfg) => (i.scale && i.scale !== (cfg?.style?.scale ?? "linear") ? i.scale : undefined),
    decode: (v) => (v === "log" || v === "linear" ? { scale: v } : null),
  },
  {
    // x = outside the range: two letters, below the minimum then above the maximum. d = server default
    // (black), e = extend (palette end colour), t = transparent. "te" = transparent below, extend above.
    // Omitted when equal to the layer's config default (`style.outside`, else "dd").
    key: "x",
    encode: (i, cfg) =>
      i.outside && !sameOutside(i.outside, configOutside(cfg)) ? encodeOutside(i.outside) : undefined,
    decode: (v) => {
      const o = decodeOutside(v);
      return o ? { outside: o } : null;
    },
  },
  {
    // c = crop window "lo,hi" (data units, inside the colour range `r`). Clamped on decode (codec).
    key: "c",
    encode: (i) => (i.crop ? `${fmtNum(i.crop[0])},${fmtNum(i.crop[1])}` : undefined),
    decode: (v) => {
      const [a, b] = v.split(",").map(num);
      return a != null && b != null && a < b ? { crop: [a, b] } : null;
    },
  },
  {
    // d = pinned to a window of its own, written as the portal's (see when.ts). ",1d" tells a day as such from an
    // old link's day, which takes the time of the portal's window.
    key: "d",
    encode: ({ when }, cfg) => {
      if (!when) return undefined;
      const text = encodeWhen(when, { colon: false });
      return when.unit === "day" && when.days === 1 && showsSlot(cfg) ? `${text},1d` : text;
    },
    decode: (v, cfg, portal) => {
      const when = decodeWhen(v);
      if (!when) return null;
      const old = when.unit === "day" && !v.includes(",") && portal.unit === "minute" && showsSlot(cfg);
      return { when: old ? minuteWindow(instantAt(when.end, timeOf(portal.end))) : when };
    },
  },
];
