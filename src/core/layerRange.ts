// The span of dates an ended layer has data for, as a short tag for the layer list. Pure.
//
// Sources, best first, for each end of the range:
//   1. public/snapshots/latest.json (`latest`, and `start` when the snapshot writer knows it);
//   2. the layer's `statusNote` ("last file 2016-12-31", "stops at 2024-01-18", "up to 2026-11-02", "No data after ...");
//   3. the layer's title ("(2002-2016)", "Ended 20211115", "Ended 2022", "stops 18-Jan-2024").
// The `Verified`/`checked` dates in a note are when someone looked, not data dates, so they are ignored.
import type { LayerConfig } from "./types";

export interface RangeSnapshot {
  latest?: string;
  start?: string;
}

export interface LayerRange {
  /** First date (or year) with data, or null when unknown. */
  start: string | null;
  /** Last date (or year) with data, or null when unknown. */
  end: string | null;
}

const MONTHS: readonly string[] = [
  "jan",
  "feb",
  "mar",
  "apr",
  "may",
  "jun",
  "jul",
  "aug",
  "sep",
  "oct",
  "nov",
  "dec",
];
const ISO = String.raw`(\d{4}-\d{2}-\d{2})`;

const pad = (n: string | number): string => String(n).padStart(2, "0");

/** The last data date a status note states, or null. */
function endFromNote(note: string | undefined): string | null {
  if (!note) return null;
  const text = note.replace(new RegExp(String.raw`(?:verified|checked)\s+${ISO}`, "gi"), "");
  const patterns = [
    new RegExp(String.raw`last found\s+${ISO}`, "i"),
    new RegExp(String.raw`last (?:daily |monthly )?file(?: starts)?(?: is)?\s+${ISO}`, "i"),
    new RegExp(String.raw`(?:stops at|data end|ends?|no data after|exists after|after|up to)\s+${ISO}`, "i"),
  ];
  for (const re of patterns) {
    const m = re.exec(text);
    if (m?.[1]) return m[1];
  }
  const year = /last annual file is\s+(\d{4})\b/i.exec(text);
  return year?.[1] ?? null;
}

/** Dates a title states: "(2002-2016)", "Ended 20211115", "ended 1/2023", "Ended 2022", "stops 18-Jan-2024". */
function fromTitle(title: string): LayerRange {
  const span = /\((\d{4})\s*-\s*(\d{4})\)/.exec(title);
  if (span) return { start: span[1] ?? null, end: span[2] ?? null };
  const compact = /ended\s+(\d{4})(\d{2})(\d{2})\b/i.exec(title);
  if (compact) return { start: null, end: `${compact[1]}-${compact[2]}-${compact[3]}` };
  const stops = /stops\s+(\d{1,2})-([A-Za-z]{3})-(\d{4})/.exec(title);
  const mon = stops ? MONTHS.indexOf((stops[2] ?? "").toLowerCase()) : -1;
  if (stops && mon >= 0) return { start: null, end: `${stops[3]}-${pad(mon + 1)}-${pad(stops[1] ?? "")}` };
  const monthYear = /ended\s+(\d{1,2})\/(\d{4})\b/i.exec(title);
  if (monthYear) return { start: null, end: `${monthYear[2]}-${pad(monthYear[1] ?? "")}` };
  const year = /ended\s+(\d{4})\b/i.exec(title);
  return { start: null, end: year?.[1] ?? null };
}

/** First and last date known for a layer; either may be null. */
export function layerRange(
  layer: Pick<LayerConfig, "title" | "statusNote">,
  snap?: RangeSnapshot | null,
): LayerRange {
  const t = fromTitle(layer.title);
  return {
    start: snap?.start ?? t.start,
    end: snap?.latest ?? endFromNote(layer.statusNote) ?? t.end,
  };
}

/** "2012-01-02 to 2026-11-20", "until 2026-11-20", or "Ended" when nothing is known. */
export function formatRange(r: LayerRange): string {
  if (r.start && r.end) return `${r.start} to ${r.end}`;
  if (r.end) return `until ${r.end}`;
  if (r.start) return `from ${r.start}`;
  return "Ended";
}
