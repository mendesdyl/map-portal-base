import { afterEach, describe, expect, it, vi } from "vitest";
import { dayWindow, type AppConfig, type LayerConfig, type LayerContext, type LonLat } from "map-portal-base";
import { clickAt, createRegistry } from "map-portal-base/testing";
import type VectorLayer from "ol/layer/Vector";
import { stations } from "./stations";

const layer = {
  id: "air",
  title: "Air",
  source: { type: "stations", url: "/data/air.json", color: "#ff0000" },
} as unknown as LayerConfig;
const HERE: LonLat = [10, 20];

/** Puts the layer on a map that is not there, and gives what it drew and what the user reads. */
function draw(app: object = {}) {
  let message: string | undefined;
  const ctx = {
    app,
    status: ({ level, text }) => (message = `${level}: ${text}`),
    clearStatus: () => (message = undefined),
  } as Partial<LayerContext> as LayerContext;
  const inst = { uid: "air", id: "air", opacity: 1, visible: true };
  const handle = createRegistry([stations()]).factory("stations")?.(
    layer,
    inst,
    dayWindow("2026-01-01"),
    ctx,
  );
  const source = (handle?.layer as VectorLayer).getSource();
  return {
    places: () => source?.getFeatures().map((f) => f.getGeometry()?.getExtent().slice(0, 2)),
    drawn: () => source?.getFeatures().length,
    message: () => message,
    remove: () => handle?.dispose?.(),
  };
}

const answer =
  (body: unknown, status = 200) =>
  async () =>
    Response.json(body, { status });
/** A server that never answers: only the signal that the request was given ends it. */
const silence = (_url: string, { signal }: RequestInit = {}) =>
  new Promise<Response>((_, reject) => signal?.addEventListener("abort", () => reject(signal.reason)));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("when the file came", () => {
  it("draws every station, and answers a click with the nearest", async () => {
    const all = [
      { at: [10.1, 20], value: 1 },
      { at: [10.01, 20], value: 2 },
    ];
    vi.stubGlobal("fetch", answer({ stations: all }));
    const map = draw();
    await vi.waitFor(() => expect(map.drawn()).toBe(2));
    expect(map.message()).toBeUndefined();
    expect(await clickAt([stations()], layer, HERE)).toEqual([{ kind: "ok", items: [{ value: 2 }] }]);
  });

  it("draws and finds them in a portal in degrees too", async () => {
    vi.stubGlobal("fetch", answer({ stations: [{ at: [10.01, 20], value: 2 }] }));
    const app = { map: { projection: "EPSG:4326" } } as AppConfig;
    const map = draw(app);
    await vi.waitFor(() => expect(map.drawn()).toBe(1));
    expect(map.places()).toEqual([[10.01, 20]]);
    // About a kilometre away is near at 1000 m a pixel, and not at 50.
    expect(await clickAt([stations()], layer, HERE, { app })).toEqual([
      { kind: "ok", items: [{ value: 2 }] },
    ]);
    expect(await clickAt([stations()], layer, HERE, { app, resolution: 50 })).toEqual([{ kind: "none" }]);
  });

  it.each([
    ["no station near the click", [{ at: [50, 20], value: 1 }]],
    ["an empty list", []],
  ])("says that nothing is there: %s", async (_, list) => {
    vi.stubGlobal("fetch", answer({ stations: list }));
    const map = draw();
    await vi.waitFor(() => expect(map.message()).toBeUndefined());
    expect(map.drawn()).toBe(list.length);
    expect(await clickAt([stations()], layer, HERE)).toEqual([{ kind: "none" }]);
  });
});

describe("a failure is told on the map and in the popup, and never reads as nothing there", () => {
  const good = { at: HERE, value: 1 };
  it.each([
    ["a server error", answer({}, 503), "HTTP 503"],
    ["another form", answer({ error: "database down" }), "the file has no list of stations"],
    ["no object at all", answer(null), "the file has no list of stations"],
    ["a station without a place", answer({ stations: [good, { value: 2 }] }), "station 2 cannot be read"],
    [
      "a place that is no number",
      answer({ stations: [{ ...good, at: [10, null] }] }),
      "station 1 cannot be read",
    ],
    [
      "a value that is no number",
      answer({ stations: [{ ...good, value: "7" }] }),
      "station 1 cannot be read",
    ],
    ["no answer", silence, "nothing came"],
  ])("%s", async (_, fetch, why) => {
    vi.stubGlobal("fetch", fetch);
    // The time that a server gets is over at once.
    vi.spyOn(AbortSignal, "timeout").mockImplementation(() => {
      const limit = new AbortController();
      setTimeout(() => limit.abort(new DOMException("nothing came", "TimeoutError")));
      return limit.signal;
    });
    const reason = `the service did not answer (${why})`;
    const map = draw();
    await vi.waitFor(() => expect(map.message()).toBe(`error: Air: ${reason}`));
    expect(map.drawn()).toBe(0);
    expect(await clickAt([stations()], layer, HERE)).toEqual([{ kind: "failed", reason }]);
  });
});

it("leaves no message behind when the layer is removed while it loads", async () => {
  let fail = (_: Error) => {};
  vi.stubGlobal("fetch", () => new Promise((_, reject) => (fail = reject)));
  const map = draw();
  expect(map.message()).toBe("busy: Loading Air…");
  map.remove();
  fail(new Error("too late"));
  await new Promise((done) => setTimeout(done));
  expect(map.message()).toBeUndefined();
});
