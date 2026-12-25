// What the legend shows for a layer whose colours we do not paint ourselves. The config's legend image is the
// default; a source type may register a builder that asks for another image (e.g. one that follows the
// palette), or adds a line of text or colour classes.
import type { AppConfig, LayerConfig, LayerInstance, PointClasses, When } from "../core/types";

export interface LegendRequest {
  /** The layer as it is drawn now: a replacement service has its own source. */
  cfg: LayerConfig;
  inst: LayerInstance;
  /** What the layer shows now: one day or slot, or the window it takes. */
  when: When;
  app: AppConfig;
}

export interface Legend {
  /** Address of a picture of the colour scale; null for none. */
  image?: string | null;
  /** A line under that picture, e.g. the name of the file on show. */
  caption?: string | null;
  /** One row per colour class. */
  classes?: PointClasses;
}

export type LegendBuilder = (request: LegendRequest) => Legend;

/** Shown for a layer whose builder broke. */
export const NO_LEGEND: Readonly<Legend> = {
  image: null,
  caption: "The legend of this layer could not be made.",
};

/** The config's legend, with what the source type's builder adds or changes. */
export function legendOf(build: LegendBuilder | undefined, request: LegendRequest): Legend {
  return { image: request.cfg.legend?.url ?? null, ...build?.(request) };
}

/**
 * What a builder gave, when it is a legend. Throws and names the part that is not, so that a wrong one costs its
 * own layer the legend and not all the others, which are drawn together.
 */
export function checkedLegend(legend: unknown): Legend {
  /** What may be left out; `null` stands for nothing where the type says so. */
  const optional = (value: unknown, type: "string" | "number", where: string, orNull = false) => {
    if (value !== undefined && !(orNull && value === null)) required(value, type, where);
  };
  if (legend === undefined || legend === null) return legend as unknown as Legend; // adds nothing
  const { image, caption, classes, then } = parts(legend, "the legend");
  // The legend is drawn at once, so a promise of one would show as no legend at all.
  if (then) throw new Error("the legend is not there yet: a builder cannot be async");
  optional(image, "string", "image", true);
  optional(caption, "string", "caption", true);
  if (classes === undefined) return legend;
  const { title, unit, breaks, missing } = parts(classes, "classes");
  optional(title, "string", "classes.title");
  optional(unit, "string", "classes.unit");
  if (!Array.isArray(breaks)) throw new Error("classes.breaks is not a list");
  const row = (value: unknown, where: string) => {
    const { label, color, min, max } = parts(value, where);
    required(label, "string", `${where}.label`);
    required(color, "string", `${where}.color`);
    optional(min, "number", `${where}.min`);
    optional(max, "number", `${where}.max`);
  };
  breaks.forEach((b, i) => row(b, `classes.breaks[${i}]`));
  if (missing !== undefined) row(missing, "classes.missing");
  return legend;
}

function parts(value: unknown, where: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null) throw new Error(`${where} is not an object`);
  return value as Record<string, unknown>;
}

function required(value: unknown, type: "string" | "number", where: string): void {
  if (typeof value !== type) throw new Error(`${where} is not a ${type}`);
}
