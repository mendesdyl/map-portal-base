import { afterEach, describe, expect, it, vi } from "vitest";
import { failed } from "../core/answer";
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
  it("has no line when everything is older than the limit", () => {
    const now = Date.UTC(2026, 11, 15, 15, 0);
    expect(liveLines([flow, height], req(), now)).toHaveLength(2);
    expect(liveLines([flow, height], req(), now + 4 * 86_400_000)).toEqual([]);
    expect(liveLines([], req(), now)).toEqual([]);
  });
});

describe("fetchLive", () => {
  const now = Date.UTC(2026, 11, 16, 2, 0);
  const { signal } = new AbortController();
  const ask = (reader: LiveReader | undefined = read) => fetchLive(reader, req(), signal, now);
  const answers = (body: unknown, status = 200) =>
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json(body, { status })));
  afterEach(() => vi.unstubAllGlobals());

  it("tells a reading, no recent reading and no answer apart", async () => {
    answers({ v: 10.9, t: Date.UTC(2026, 11, 16, 1, 42) });
    expect(await ask()).toEqual({ kind: "ok", items: ["Latest: 10.9 °C · Dec 16, 01:42 UTC"] });
    answers({ v: 10.9, t: Date.UTC(2026, 10, 1) });
    expect(await ask()).toEqual({ kind: "none" });
    answers({}, 503);
    expect(await ask()).toEqual(failed("the service did not answer (HTTP 503)"));
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    expect(await ask()).toEqual(failed("the service did not answer (offline)"));
  });
  it("takes a reader that throws for no answer: the service said something went wrong", async () => {
    answers({ error: "bad station" });
    const strict: LiveReader = (json) => {
      throw new Error((json as { error: string }).error);
    };
    expect(await ask(strict)).toEqual(failed("the service did not answer (bad station)"));
  });
  it("ends a request that stays silent", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", () => new Promise(() => {}));
    const answer = ask();
    await vi.advanceTimersByTimeAsync(15_000);
    expect(await answer).toEqual(failed("the service did not answer (nothing within 15 s)"));
    vi.useRealTimers();
  });
  it("names the reader when no feature brought it, and asks nothing", async () => {
    const get = vi.fn();
    vi.stubGlobal("fetch", get);
    expect(await fetchLive(undefined, req(), signal)).toEqual(
      failed('this portal has no reader called "any"'),
    );
    expect(get).not.toHaveBeenCalled();
  });
});
