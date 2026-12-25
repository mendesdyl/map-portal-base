// How the point popup writes a value. Pure.

/** Up to 4 significant digits, no exponent for ordinary magnitudes. */
export function formatValue(v: number): string {
  if (v === 0) return "0";
  const a = Math.abs(v);
  if (a >= 1e5 || a < 1e-3) return v.toExponential(2);
  return String(Number(v.toPrecision(4)));
}
