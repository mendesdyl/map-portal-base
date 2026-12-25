// Requests to the service whose pixels we repaint (GIBS), pure: the slot a layer shows, tile geometry and URLs.
import { isSubDaily, parseStep } from "../core/steps";
import type {
  AppState,
  GibsWmtsSource,
  IsoDate,
  IsoTime,
  LayerInstance,
  TimeTemplate,
  ValueUnits,
} from "../core/types";
import { fillTileTokens, fillTimeTokens, snapTime } from "../time/template";

export interface ServiceSlot {
  date: IsoDate;
  /** Null for daily and longer products. */
  time: IsoTime | null;
}

export function serviceSlot(
  t: TimeTemplate,
  inst: Pick<LayerInstance, "date">,
  state: Pick<AppState, "date" | "time">,
): ServiceSlot {
  const step = parseStep(t.step);
  const date = inst.date ?? state.date;
  if (!step || !isSubDaily(step)) return { date, time: null };
  return { date, time: snapTime(state.time ?? "00:00", step.minutes) };
}

export interface TileCoord {
  z: number;
  x: number;
  y: number;
}

export const toLayerUnits = (v: number, u: ValueUnits | undefined): number =>
  v * (u?.scale ?? 1) + (u?.offset ?? 0);
// ---------- Web Mercator tiles ----------

/** The tile holding a point, and the pixel inside it. */
export function tileAt(lon: number, lat: number, z: number): TileCoord & { i: number; j: number } {
  const n = 2 ** z;
  const wrapped = ((((lon + 180) % 360) + 360) % 360) / 360;
  const phi = (Math.max(-85.05112878, Math.min(85.05112878, lat)) * Math.PI) / 180;
  const fy = (1 - Math.asinh(Math.tan(phi)) / Math.PI) / 2;
  const px = Math.min(n * 256 - 1, Math.floor(wrapped * n * 256));
  const py = Math.min(n * 256 - 1, Math.max(0, Math.floor(fy * n * 256)));
  return { z, x: Math.floor(px / 256), y: Math.floor(py / 256), i: px % 256, j: py % 256 };
}

// ---------- GIBS ----------

export function gibsTileUrl(src: GibsWmtsSource, slot: ServiceSlot, tile: TileCoord): string {
  return fillTileTokens(fillTimeTokens(src.url, slot.date, slot.time), tile, 2 ** tile.z);
}
