// A feature of the demo, written like any portal's own: it reads the latest value from two services that the
// demo's layers name in `popup.live.parser`. Both allow browsers to read them from any site.
import { prettyUnits, type Feature, type Reading } from "../src/index";

interface UsgsSeries {
  variable?: { variableName?: unknown; unit?: { unitCode?: unknown }; noDataValue?: unknown };
  values?: Array<{ value?: Array<{ value?: unknown; dateTime?: unknown }> }>;
}

/**
 * Readings from a USGS `nwis/iv` JSON answer (the newest value of each series with one). A site without any has
 * an empty list of series. Throws when there are series and none of them can be read.
 */
export function parseUsgsIv(json: unknown): Reading[] {
  const series = (json as { value?: { timeSeries?: unknown } } | null)?.value?.timeSeries;
  if (!Array.isArray(series)) throw new Error("no time series in the answer");
  const out: Reading[] = [];
  let unreadable = 0;
  for (const ts of series as UsgsSeries[]) {
    const nodata = Number(ts.variable?.noDataValue);
    const values = ts.values?.[0]?.value;
    if (Array.isArray(values) && !values.length) continue;
    const last = values?.[values.length - 1];
    const value = Number(last?.value);
    const time = Date.parse(String(last?.dateTime ?? ""));
    if (last && value === nodata) continue;
    if (!last || !Number.isFinite(value) || !Number.isFinite(time)) {
      unreadable++;
      continue;
    }
    const name = String(ts.variable?.variableName ?? "");
    out.push({
      label: name.split(",")[0]?.trim() ?? "",
      value,
      units: prettyUnits(String(ts.variable?.unit?.unitCode ?? "")),
      time,
    });
  }
  if (unreadable && !out.length) throw new Error("the readings in the answer cannot be read");
  return out;
}

interface CoopsAnswer {
  data?: Array<{ t?: unknown; v?: unknown }>;
  /** Sent with status 200. */
  error?: { message?: unknown };
}

/** The reading from a CO-OPS `datagetter` answer (`date=latest`, GMT). `units` comes from config. */
export function parseCoopsLatest(json: unknown, units: string): Reading[] {
  const { data, error } = (json ?? {}) as CoopsAnswer;
  const message = String(error?.message ?? "");
  if (/^\s*No data was found/i.test(message)) return []; // a station that has nothing, not a failure
  if (error) throw new Error(message || "an error without a message");
  if (!Array.isArray(data)) throw new Error("no data in the answer");
  if (!data.length) return [];
  const last = data[data.length - 1];
  if (typeof last?.v === "string" && last.v.trim() === "") return []; // it measured nothing then
  const value = Number(last?.v);
  const time = Date.parse(`${String(last?.t ?? "").replace(" ", "T")}Z`);
  if (!Number.isFinite(value) || !Number.isFinite(time))
    throw new Error("the reading in the answer cannot be read");
  return [{ label: "", value, units, time }];
}

export const liveReaders = (): Feature => ({
  id: "demo-live-readers",
  setup(api) {
    api.liveReader("usgs-iv", (json) => parseUsgsIv(json));
    api.liveReader("coops-latest", (json, request) => parseCoopsLatest(json, request.units));
  },
});
