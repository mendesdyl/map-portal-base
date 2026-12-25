import { afterEach, describe, expect, it, vi } from "vitest";
import type { LiveRequest } from "./featurePopup";
import { fetchLive, liveLines, prettyUnits, readingText, type LiveReader, type Reading } from "./featureLive";

const at = Date.UTC(2026, 11, 15, 14, 30);
const flow: Reading = { label: "Streamflow", value: 1230, units: "ft³/s", time: at };
const height: Reading = { label: "Gage height", value: 0.86, units: "ft", time: at };
/** Reads `{ v, t }`; anything else holds no reading. */
const read: LiveReader = (json, r) => {
  const { v, t } = json as { v?: number; t?: number };
  return v === undefined || t === undefined ? [] : [{ label: "", value: v, units: r.units, time: t }];
};
const req = (over: Partial<LiveRequest> = {}): LiveRequest => ({
  url: "https://x.test/",
  parser: "any",
  units: "°C",
  maxAgeHours: 72,
  ...over,
});

describe("prettyUnits", () => {
  it("raises the exponents", () => {
    expect(prettyUnits("m3/s")).toBe("m³/s");
    expect(prettyUnits("ft3/s")).toBe("ft³/s");
    expect(prettyUnits("deg C")).toBe("deg C");
  });
});

describe("text", () => {
  it("writes the reading with its UTC time, adding the series name when there are several", () => {
    expect(readingText(flow, false)).toBe("Latest: 1,230 ft³/s · Dec 15, 14:30 UTC");
    expect(readingText(flow, true)).toBe("Latest streamflow: 1,230 ft³/s · Dec 15, 14:30 UTC");
  });
  it("says there is no recent reading when everything is older than the limit", () => {
    const now = Date.UTC(2026, 11, 15, 15, 0);
    expect(liveLines([flow, height], req(), now)).toHaveLength(2);
    expect(liveLines([flow, height], req(), now + 4 * 86_400_000)).toEqual(["No recent reading"]);
    expect(liveLines([], req(), now)).toEqual(["No recent reading"]);
  });
});

describe("fetchLive", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("returns the lines, or null on a failed request or a bad body", async () => {
    const now = Date.UTC(2026, 11, 16, 2, 0);
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue({ ok: true, json: async () => ({ v: 10.9, t: Date.UTC(2026, 11, 16, 1, 42) }) }),
    );
    expect(await fetchLive(read, req(), new AbortController().signal, now)).toEqual([
      "Latest: 10.9 °C · Dec 16, 01:42 UTC",
    ]);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 500 }));
    expect(await fetchLive(read, req(), new AbortController().signal, now)).toBeNull();
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    expect(await fetchLive(read, req(), new AbortController().signal, now)).toBeNull();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => ({ weird: 1 }) }));
    expect(await fetchLive(read, req(), new AbortController().signal, now)).toEqual(["No recent reading"]);
  });
  it("asks nothing when no feature brought the reader the layer names", async () => {
    const get = vi.fn();
    vi.stubGlobal("fetch", get);
    expect(await fetchLive(undefined, req(), new AbortController().signal)).toBeNull();
    expect(get).not.toHaveBeenCalled();
  });
});
