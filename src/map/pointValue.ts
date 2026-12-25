// How the point popup writes a value and its date. Pure.
import type { AppState, IsoDate, LayerInstance } from "../core/types";

/** Up to 4 significant digits, no exponent for ordinary magnitudes. */
export function formatValue(v: number): string {
  if (v === 0) return "0";
  const a = Math.abs(v);
  if (a >= 1e5 || a < 1e-3) return v.toExponential(2);
  return String(Number(v.toPrecision(4)));
}

/** Date the value is for: a study layer's pinned date, else the app date. */
export const valueDate = (inst: Pick<LayerInstance, "date">, state: Pick<AppState, "date">): IsoDate =>
  inst.date ?? state.date;
