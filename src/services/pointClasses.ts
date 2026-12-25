// Class breaks of a point layer (`classes` of a snapshot-points source): which class a value falls in, its
// colour and its legend text. No DOM, no OpenLayers.
import type { PointClass, PointClasses } from "../core/types";

/** The class a value falls in: the first break whose `max` it does not exceed (the last has no max). */
export function classFor(value: number | null | undefined, classes: PointClasses): PointClass | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  for (const b of classes.breaks) if (b.max === undefined || value <= b.max) return b;
  return classes.breaks.at(-1) ?? null;
}

/** Colour of a record's class, or the `missing` colour (null when neither applies). */
export function colorFor(value: unknown, classes: PointClasses): string | null {
  const v = typeof value === "number" ? value : null;
  return classFor(v, classes)?.color ?? classes.missing?.color ?? null;
}

/** Legend text of one class: "0.5 to 1.1 m", "under 0.5 m", "over 3 m". */
export function classRange(b: PointClass, unit = ""): string {
  const u = unit ? ` ${unit}` : "";
  if (b.min !== undefined && b.max !== undefined)
    return b.min === 0 ? `up to ${b.max}${u}` : `${b.min} to ${b.max}${u}`;
  if (b.max !== undefined) return `up to ${b.max}${u}`;
  if (b.min !== undefined) return `over ${b.min}${u}`;
  return "";
}
