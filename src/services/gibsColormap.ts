// NASA GIBS colour maps (XML, v1.3): the colour of each value class, which we invert to get values back
// from GIBS tiles. Parsed with a regular expression so it also runs in Node. Pure apart from the cached fetch.

export interface ColourClass {
  rgb: [number, number, number];
  /** Class interval in the service's units; null = open end. */
  lo: number | null;
  hi: number | null;
  /** Representative value: the middle (geometric when the classes are logarithmic). */
  value: number;
}

export interface Colormap {
  classes: ColourClass[];
  /** The class a pixel colour stands for; null = not a colour of this map (no data). */
  classOf(r: number, g: number, b: number): ColourClass | null;
  /** A colour that the map lists without a value (no data, land, cloud). Any other colour is not from this map. */
  noValue(r: number, g: number, b: number): boolean;
}

/** Unknown colours (none are expected in PNG tiles) take the nearest class within this RGB distance. */
const NEAR = 6;

const attr = (tag: string, name: string): string | undefined =>
  new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];

const bound = (s: string): number | null => (/INF/i.test(s) ? null : Number(s));

export function parseColormap(xml: string): Colormap {
  // The classes of a map that was cut off would be right for some colours and wrong for the rest.
  if (!(/<ColorMaps[\s>]/.test(xml) ? /<\/ColorMaps>/ : /<\/ColorMap>/).test(xml))
    throw new Error("Not a whole GIBS colour map.");
  const raw: Array<Omit<ColourClass, "value">> = [];
  const listed: ColourClass["rgb"][] = [];
  for (const [tag] of xml.matchAll(/<ColorMapEntry\b[^>]*>/g)) {
    const rgb = attr(tag, "rgb")?.split(",").map(Number);
    if (rgb?.length !== 3) continue;
    listed.push(rgb as ColourClass["rgb"]);
    if (attr(tag, "transparent") === "true" || attr(tag, "nodata") === "true") continue;
    const text = attr(tag, "value") ?? attr(tag, "sourceValue");
    if (!text) continue;
    const parts = text.replace(/[[\]()]/g, "").split(",");
    const [first = "", second = first] = parts;
    const lo = bound(first);
    const hi = bound(second);
    if (Number.isNaN(lo) || Number.isNaN(hi) || (lo === null && hi === null)) continue;
    raw.push({ rgb: rgb as ColourClass["rgb"], lo, hi });
  }
  if (raw.length === 0) throw new Error("Not a GIBS colour map.");
  const closed = raw.flatMap((c) =>
    c.lo !== null && c.hi !== null && c.hi > c.lo ? [{ lo: c.lo, width: c.hi - c.lo }] : [],
  );
  const first = closed[0]?.width ?? 0;
  const last = closed[closed.length - 1]?.width ?? 0;
  const log = closed.length > 1 && closed.every((c) => c.lo > 0) && last > 3 * first;
  const classes = raw.map((c): ColourClass => {
    let value: number;
    // An open class sits half a neighbouring class beyond its one bound.
    if (c.lo === null) value = (c.hi ?? 0) - first / 2;
    else if (c.hi === null) value = c.lo + last / 2;
    else value = log ? Math.sqrt(c.lo * c.hi) : (c.lo + c.hi) / 2;
    return { ...c, value };
  });
  const key = (r: number, g: number, b: number) => (r << 16) | (g << 8) | b;
  const byRgb = new Map(classes.map((c) => [key(...c.rgb), c]));
  const apart = (rgb: ColourClass["rgb"], r: number, g: number, b: number) =>
    (rgb[0] - r) ** 2 + (rgb[1] - g) ** 2 + (rgb[2] - b) ** 2;
  const classOf = (r: number, g: number, b: number): ColourClass | null => {
    const exact = byRgb.get(key(r, g, b));
    if (exact) return exact;
    let best: ColourClass | null = null;
    let bestD = NEAR * NEAR + 1;
    for (const c of classes) {
      const d = apart(c.rgb, r, g, b);
      if (d < bestD) [best, bestD] = [c, d];
    }
    return best;
  };
  return {
    classes,
    classOf,
    noValue: (r, g, b) => !classOf(r, g, b) && listed.some((rgb) => apart(rgb, r, g, b) <= NEAR * NEAR),
  };
}

/** Gives the colour map at an address, with the user's key in it when the service needs one. */
export type Colormaps = (address: string) => Promise<Colormap>;

/**
 * Fetches each colour map once. For one portal: what came back for one user's key, a refusal included, is not
 * for another portal's. A failure is not kept.
 */
export function createColormaps(): Colormaps {
  const cache = new Map<string, Promise<Colormap>>();
  return (address) => {
    let p = cache.get(address);
    if (!p) {
      p = fetch(address).then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return parseColormap(await res.text());
      });
      p.catch(() => cache.delete(address));
      cache.set(address, p);
    }
    return p;
  };
}
