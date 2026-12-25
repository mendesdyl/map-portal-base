// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { answerOf, failed } from "../core/answer";
import type { AppConfig, LayerConfig, LayerInstance } from "../core/types";
import { NoKey } from "../services/serviceKeys";
import { mapServerQuery } from "./arcgisQuery";
import { ask, whyNoAnswer, type IdentifyRequest } from "./identify";
import { gibsValue } from "./serviceValue";

const url = "https://open.test/arcgis/rest/services/zones/MapServer";
const zones = {
  id: "zones",
  title: "Zones",
  source: { type: "arcgis-mapserver", url },
  popup: { title: ["{NAME}"], query: { layer: 1 } },
} as unknown as LayerConfig;
const request = (over: Partial<IdentifyRequest> = {}): IdentifyRequest => ({
  app: { hosts: { "open.test": { cors: true } } } as unknown as AppConfig,
  cfg: zones,
  inst: { uid: "u", id: "zones", opacity: 1, visible: true } as LayerInstance,
  state: { date: "2026-12-10", time: null } as never,
  lonLat: [10, 20],
  pixel: [5, 5],
  resolution: 1000,
  map: {} as never,
  signal: new AbortController().signal,
  keyed: (u) => u,
  ...over,
});
const answer = (body: unknown, status = 200) =>
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify(body), { status })));
afterEach(() => vi.unstubAllGlobals());

describe("ask", () => {
  it("hands on an answer that is there at once, without a promise", () => {
    expect(ask({ identify: () => answerOf([1]) as never }, request())).toEqual({ kind: "ok", items: [1] });
  });
  it("turns an error into a failure, thrown or rejected", async () => {
    const thrower = () => {
      throw new Error("HTTP 503");
    };
    const failure = failed("the service did not answer (HTTP 503)");
    expect(ask({ identify: thrower }, request())).toEqual(failure);
    expect(await ask({ identify: async () => thrower() }, request())).toEqual(failure);
  });
  it("one provider that fails changes nothing for another", async () => {
    const providers = [
      { identify: () => Promise.reject(new Error("down")) },
      { identify: () => Promise.resolve(answerOf([7])) },
      { identify: () => Promise.resolve(answerOf([])) },
    ];
    const answers = await Promise.all(providers.map((p) => ask(p as never, request())));
    expect(answers.map((a) => a.kind)).toEqual(["failed", "ok", "none"]);
  });
});

describe("whyNoAnswer", () => {
  it("reads on from the layer's name", () => {
    expect(whyNoAnswer(new NoKey())).toBe("the service needs your own key");
    expect(whyNoAnswer(undefined)).toBe("the service did not answer");
    expect(whyNoAnswer("odd")).toBe("the service did not answer (odd)");
  });
});

describe("mapServerQuery", () => {
  it("applies to pictures from a MapServer with a query in their popup config", () => {
    expect(mapServerQuery.applies(zones, {})).toBe(true);
    expect(mapServerQuery.applies({ ...zones, popup: { title: ["x"] } }, {})).toBe(false);
    expect(mapServerQuery.applies({ ...zones, source: { type: "kml", url } } as LayerConfig, {})).toBe(false);
  });
  it("tells features, no features and no answer apart", async () => {
    answer({ features: [{ attributes: { OBJECTID: 3, NAME: "A" }, geometry: { x: 10, y: 20 } }] });
    const found = await ask(mapServerQuery, request());
    expect(found).toMatchObject({ kind: "ok", items: [{ id: "3", props: { NAME: "A" } }] });
    expect(String(vi.mocked(fetch).mock.calls[0]![0])).toContain(`${url}/1/query?`);
    answer({ features: [] });
    expect(await ask(mapServerQuery, request())).toEqual({ kind: "none" });
    answer({}, 500);
    expect(await ask(mapServerQuery, request())).toEqual(failed("the service did not answer (HTTP 500)"));
    // ArcGIS reports errors with status 200.
    answer({ error: { code: 400, message: "Invalid query" } });
    expect(await ask(mapServerQuery, request())).toEqual(
      failed("the service did not answer (Invalid query)"),
    );
  });
  it("asks nothing of a host that browsers cannot read, or without the key", async () => {
    answer({ features: [] });
    const closed = request({ app: { hosts: {} } as unknown as AppConfig });
    expect((await ask(mapServerQuery, closed)).kind).toBe("failed");
    const keyless = request({
      keyed: () => {
        throw new NoKey();
      },
    });
    expect(await ask(mapServerQuery, keyless)).toEqual(failed("the service needs your own key"));
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe("gibsValue", () => {
  const source = {
    type: "gibs-wmts",
    url: "https://open.test/wmts",
    layer: "L",
    maxZoom: 2,
    colormap: "https://open.test/colormaps/down.xml",
    time: { step: "P1D" },
  };
  const cfg = { ...zones, source } as unknown as LayerConfig;
  it("a service that is down is a failure, never no data", async () => {
    answer({}, 503);
    expect(gibsValue.applies(cfg, {})).toBe(true);
    expect(await ask(gibsValue, request({ cfg }))).toMatchObject({
      kind: "failed",
      reason: expect.stringContaining("the service did not answer"),
    });
  });
});
