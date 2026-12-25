import { describe, expect, it } from "vitest";
import pkg from "../package.json";
import type { PortalApi } from "../src/index";
import { liveReaders, parseCoopsLatest, parseUsgsIv } from "./liveReaders";

// Shapes trimmed from live answers (2026-12-15).
const usgs = {
  value: {
    timeSeries: [
      {
        variable: {
          variableName: "Streamflow, ft&#179;/s",
          unit: { unitCode: "ft3/s" },
          noDataValue: -999999,
        },
        values: [{ value: [{ value: "1230.00", dateTime: "2026-12-15T08:30:00.000-06:00" }] }],
      },
      {
        variable: { variableName: "Gage height, ft", unit: { unitCode: "ft" }, noDataValue: -999999 },
        values: [{ value: [{ value: "0.86", dateTime: "2026-12-15T08:30:00.000-06:00" }] }],
      },
      {
        variable: {
          variableName: "Temperature, water, °C",
          unit: { unitCode: "deg C" },
          noDataValue: -999999,
        },
        values: [{ value: [{ value: "-999999", dateTime: "2026-12-15T08:30:00.000-06:00" }] }],
      },
    ],
  },
};
const coops = {
  metadata: { id: "8575512", name: "Annapolis" },
  data: [{ t: "2026-12-16 01:42", v: "10.9", f: "0,0,0" }],
};

it("the config check knows the readers that the demo brings", () => {
  const names: string[] = [];
  liveReaders().setup({ liveReader: (name: string) => names.push(name) } as unknown as PortalApi);
  const flags = [...pkg.scripts["validate:config"].matchAll(/--reader (\S+)/g)].map((m) => m[1]);
  expect(flags).toEqual(names);
});

describe("parsers", () => {
  it("reads USGS series, skips the no-data value, fixes unit superscripts", () => {
    const r = parseUsgsIv(usgs);
    expect(r).toEqual([
      { label: "Streamflow", value: 1230, units: "ft³/s", time: Date.UTC(2026, 11, 15, 14, 30) },
      { label: "Gage height", value: 0.86, units: "ft", time: Date.UTC(2026, 11, 15, 14, 30) },
    ]);
    expect(parseUsgsIv({ value: { timeSeries: [] } })).toEqual([]);
  });
  it("reads the CO-OPS latest value as GMT", () => {
    expect(parseCoopsLatest(coops, "°C")).toEqual([
      { label: "", value: 10.9, units: "°C", time: Date.UTC(2026, 11, 16, 1, 42) },
    ]);
    expect(parseCoopsLatest({ error: { message: "No data was found" } }, "°C")).toEqual([]);
    expect(parseCoopsLatest({ data: [{ t: "2026-12-16 01:42", v: "" }] }, "°C")).toEqual([]);
  });
  it("throws on anything that is not an answer with readings", () => {
    expect(() => parseUsgsIv({})).toThrow("no time series");
    expect(() => parseCoopsLatest({}, "°C")).toThrow("no data");
    for (const last of [{}, null, { t: "2026-12-16 01:42" }, { t: "today", v: "1" }])
      expect(() => parseCoopsLatest({ data: [last] }, "°C")).toThrow("cannot be read");
    expect(() => parseCoopsLatest({ error: { message: "Wrong Station ID" } }, "°C")).toThrow(
      "Wrong Station ID",
    );
  });
});
