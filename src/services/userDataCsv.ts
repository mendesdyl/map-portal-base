// CSV → GeoJSON points for the My data panel. Pure (no DOM, no OL). The lat/lon columns are found by
// name, case-insensitively: lat / latitude / y and lon / long / lng / longitude / x.
import type { UserFeatureCollection, UserFeature } from "./userData";
import { UserDataError } from "./userData";

const LAT_NAMES: readonly string[] = ["lat", "latitude", "y"];
const LON_NAMES: readonly string[] = ["lon", "long", "lng", "longitude", "x"];

/** The delimiter that splits the first line into the most cells (comma, semicolon, tab or pipe). */
export function detectDelimiter(firstLine: string): string {
  let best = ",";
  let bestN = 0;
  for (const d of [",", ";", "\t", "|"]) {
    const n = parseCsv(firstLine, d)[0]?.length ?? 0;
    if (n > bestN) {
      best = d;
      bestN = n;
    }
  }
  return best;
}

/** RFC 4180 style parsing: quoted cells may hold delimiters, quotes ("") and line breaks. Blank lines are dropped. */
export function parseCsv(text: string, delimiter = ","): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const src = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const endRow = () => {
    row.push(cell);
    cell = "";
    if (row.length > 1 || row[0]?.trim() !== "") rows.push(row);
    row = [];
  };
  for (let i = 0; i < src.length; i++) {
    const c = src[i] as string;
    if (quoted) {
      if (c === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += c;
    } else if (c === '"' && cell === "") quoted = true;
    else if (c === delimiter) {
      row.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      endRow();
    } else cell += c;
  }
  if (cell !== "" || row.length) endRow();
  return rows;
}

/** Indexes of the latitude and longitude columns, or null when either is missing. Names win over x/y. */
export function detectLatLon(headers: string[]): { lat: number; lon: number } | null {
  const names = headers.map((h) => h.trim().toLowerCase());
  const find = (candidates: readonly string[]) => {
    for (const c of candidates) {
      const i = names.indexOf(c);
      if (i >= 0) return i;
    }
    return -1;
  };
  const lat = find(LAT_NAMES);
  const lon = find(LON_NAMES);
  return lat >= 0 && lon >= 0 && lat !== lon ? { lat, lon } : null;
}

export interface CsvResult {
  collection: UserFeatureCollection;
  /** Rows dropped because their coordinates were missing or out of range. */
  skipped: number;
  columns: string[];
}

/** Rows become Point features; every column is kept as a string property. Throws UserDataError. */
export function csvToFeatures(text: string, opts: { maxRows: number }): CsvResult {
  const first = (text.charCodeAt(0) === 0xfeff ? text.slice(1) : text).split(/\r?\n/, 1)[0] ?? "";
  const rows = parseCsv(text, detectDelimiter(first));
  const header = rows[0] ?? [];
  // The columns come first: without them this may be anything, and a page or an error report has no rows either.
  const cols = detectLatLon(header);
  if (!cols)
    throw new UserDataError(
      "No latitude/longitude columns found. Name them lat or latitude and lon, long or longitude (or y and x).",
    );
  if (rows.length < 2) throw new UserDataError("The CSV has no data rows.");
  if (rows.length - 1 > opts.maxRows)
    throw new UserDataError(`The CSV has ${rows.length - 1} rows; the limit is ${opts.maxRows}.`);
  const columns = header.map((h, i) => h.trim() || `column ${i + 1}`);
  const features: UserFeature[] = [];
  let skipped = 0;
  for (const r of rows.slice(1)) {
    const lat = Number(r[cols.lat]?.trim());
    let lon = Number(r[cols.lon]?.trim());
    if (
      r[cols.lat]?.trim() === "" ||
      r[cols.lon]?.trim() === "" ||
      !Number.isFinite(lat) ||
      !Number.isFinite(lon)
    ) {
      skipped++;
      continue;
    }
    if (lon > 180 && lon <= 360) lon -= 360;
    if (Math.abs(lat) > 90 || Math.abs(lon) > 180) {
      skipped++;
      continue;
    }
    const properties: Record<string, string> = {};
    columns.forEach((c, i) => (properties[c] = (r[i] ?? "").trim()));
    features.push({ type: "Feature", geometry: { type: "Point", coordinates: [lon, lat] }, properties });
  }
  if (features.length === 0) throw new UserDataError("No row has a usable latitude and longitude.");
  return { collection: { type: "FeatureCollection", features }, skipped, columns };
}
