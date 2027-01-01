// @vitest-environment happy-dom
// A layer that asks a service for one area at a time, on a map that draws whenever something changes: what it asks,
// when, and what it says meanwhile. By a clock that the test moves.
import Layer from "ol/layer/Layer";
import type VectorLayer from "ol/layer/Vector";
import { get as projection } from "ol/proj";
import type VectorSource from "ol/source/Vector";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppConfig, LayerConfig, LayerInstance } from "../core/types";
import { createStatusBus, type StatusBus } from "../services/status";
import { createTurns } from "../services/turns";
import { dayWindow } from "../time/window";
import type { LayerContext, LayerHandle } from "./registry";
import { featureServerLayer } from "./sources/arcgis";

const HOST = "https://data.test";
const FRAME_MS = 16;
const ok = (ids: number[], over: object = {}) =>
  Response.json({
    objectIdFieldName: "OBJECTID",
    geometryType: "esriGeometryPoint",
    spatialReference: { wkid: 3857 },
    features: ids.map((OBJECTID) => ({ attributes: { OBJECTID }, geometry: { x: OBJECTID, y: OBJECTID } })),
    ...over,
  });
const down = (headers: HeadersInit = {}) => new Response("", { status: 500, headers });

interface View {
  extent: number[];
  resolution: number;
}
const WIDE: View = { extent: [0, 0, 1000, 1000], resolution: 10 };
const NEAR: View = { extent: [0, 0, 100, 100], resolution: 1 };
const BESIDE: View = { extent: [2000, 0, 3000, 1000], resolution: 10 };

let answer: (url: URL) => Response | Promise<Response>;
/** When each request was sent, in ms from the start, and for which layer. */
let asked: { at: number; layer: string }[];
let status: StatusBus;
let turns: ReturnType<typeof createTurns>;
let handles: LayerHandle[];

beforeEach(() => {
  vi.useFakeTimers({ now: Date.parse("2026-12-10T12:00:20Z") });
  const start = Date.now();
  asked = [];
  handles = [];
  status = createStatusBus();
  turns = createTurns();
  vi.stubGlobal("fetch", (address: string, init?: RequestInit) => {
    const url = new URL(address);
    asked.push({ at: Date.now() - start, layer: url.pathname.split("/")[1] ?? "" });
    return new Promise<Response>((give, fail) => {
      init?.signal?.addEventListener("abort", () => fail(init.signal?.reason as Error));
      Promise.resolve(answer(url)).then(give, fail);
    });
  });
});
afterEach(() => {
  handles.forEach((h) => h.dispose?.());
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** A layer on a map that shows `view`: it is drawn again when it changes, as OpenLayers does it. */
function draw(name = "A", view = WIDE, host = HOST) {
  const inst: LayerInstance = { uid: name, id: name, opacity: 1, visible: true };
  const cfg = {
    id: name,
    title: name,
    source: { type: "arcgis-featureserver", url: `${host}/${name}/FeatureServer/0` },
  } as unknown as LayerConfig;
  const app = { hosts: { "data.test": { cors: true }, "other.test": { cors: true } } };
  const handle = featureServerLayer(cfg, inst, dayWindow("2026-12-10"), {
    app: app as unknown as AppConfig,
    status: status.push,
    clearStatus: status.clearFor,
    turns,
  } as unknown as LayerContext);
  handles.push(handle);
  const source = (handle.layer as VectorLayer<VectorSource>).getSource()!;
  let [now, visible, waiting] = [view, true, false];
  const frame = () => {
    if (waiting) return;
    waiting = true;
    setTimeout(() => {
      waiting = false;
      if (visible) source.loadFeatures(now.extent, now.resolution, projection("EPSG:3857")!);
    }, FRAME_MS);
  };
  source.on("change", frame);
  frame();
  return {
    handle,
    ids: () =>
      source
        .getFeatures()
        .map((f) => Number(f.getId()))
        .sort((a, b) => a - b),
    move(to: View) {
      now = to;
      frame();
    },
    show(on: boolean) {
      visible = on;
      handle.update({ ...inst, visible: on }, dayWindow("2026-12-10"));
      if (on) frame();
    },
  };
}
const after = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const said = () => status.list().map((e) => e.text);
const button = () => status.list().find((e) => e.action)?.action;

describe("a service that keeps failing", () => {
  it("is asked again after growing pauses, a few times, and then it is said that the layer failed", async () => {
    answer = () => down();
    draw();
    await after(4000);
    expect(asked.length, "requests in 4 s").toBeLessThan(5);
    expect(said()).toEqual(["A: could not load (HTTP 500). Trying again…"]);
    await after(56_000);
    const pauses = asked.map(({ at }, i) => at - (asked[i - 1]?.at ?? 0)).slice(1);
    expect(pauses.map((ms) => Math.round(ms / 1000))).toEqual([1, 2, 4, 8]);
    expect(said()).toEqual(["A: could not load (HTTP 500)"]);
    expect(status.list()[0]).toMatchObject({ level: "error", action: { label: "Try again" } });
    await after(3_600_000);
    expect(asked, "nobody asks any more").toHaveLength(5);
  });

  it("is asked at once by the button, with all its tries, and what comes then is on the map", async () => {
    answer = () => down();
    const { ids } = draw();
    await after(60_000);
    button()!.run();
    await after(100);
    expect(asked).toHaveLength(6);
    expect(said()).toEqual(["A: could not load (HTTP 500). Trying again…"]);
    answer = () => ok([1, 2]);
    await after(5000);
    expect(asked).toHaveLength(7);
    expect(ids()).toEqual([1, 2]);
    expect(said()).toEqual([]);
    await after(60_000);
    expect(asked).toHaveLength(7);
  });

  it("says one thing all the while, so nobody hears it again and again", async () => {
    answer = () => down();
    const texts: string[] = [];
    status.subscribe((l) => texts.push(l.map((e) => `${e.id} ${e.text}`).join()));
    draw();
    await after(60_000);
    expect([...new Set(texts)]).toEqual([
      "1 Loading A…",
      "2 A: could not load (HTTP 500). Trying again…",
      "3 A: could not load (HTTP 500)",
    ]);
  });

  it("is not asked again when that cannot help", async () => {
    answer = () => new Response("", { status: 404 });
    draw();
    await after(60_000);
    expect(asked).toHaveLength(1);
    expect(said()).toEqual(["A: could not load (HTTP 404)"]);
    expect(button()?.label).toBe("Try again");
  });

  it("is left alone for as long as it asks for, whoever presses what", async () => {
    answer = () => down({ "retry-after": "90" });
    const { move } = draw();
    await after(60_000);
    expect(asked).toHaveLength(1);
    expect(said()).toEqual(["A: could not load (HTTP 500). The server asks for a pause until 12:02 UTC."]);
    move(BESIDE);
    draw("B");
    await after(20_000);
    expect(asked, "nor for another place or another layer").toHaveLength(1);
    expect(said()[1]).toBe("B: waiting. The server asks for a pause until 12:02 UTC.");
    answer = () => ok([1]);
    await after(20_000);
    expect(asked.slice(1).map(({ at }) => at)).toEqual([
      expect.closeTo(90_000, -3),
      expect.closeTo(90_000, -3),
    ]);
    expect(said()).toEqual([]);
  });

  it("several layers on one server take turns, and another server is not made to wait", async () => {
    answer = (url) => (url.host === "other.test" ? ok([1]) : down());
    const names = ["A", "B", "C", "D", "E", "F", "G", "H"];
    for (const name of names) draw(name);
    await after(500);
    expect(asked, "each asks once at first").toHaveLength(8);
    draw("Z", WIDE, "https://other.test");
    await after(100);
    expect(asked.at(-1)!.layer).toBe("Z");
    await after(10_000);
    const again = asked.slice(9).map(({ at }) => at);
    again.forEach((at, i) => expect(at - (again[i - 1] ?? 0)).toBeGreaterThanOrEqual(1000 - FRAME_MS));
    await after(3_600_000);
    expect(asked).toHaveLength(8 * 5 + 1);
    expect(said()).toEqual(names.map((name) => `${name}: could not load (HTTP 500)`));
  });

  it("is not asked for a layer that is switched off or taken away, and once more when it is back", async () => {
    answer = () => down();
    const { show } = draw();
    await after(500);
    show(false);
    await after(60_000);
    expect(asked).toHaveLength(1);
    show(true);
    await after(100);
    expect(asked).toHaveLength(2);
    await after(60_000);
    expect(asked, "it has all its tries again").toHaveLength(6);
    show(false);
    show(true);
    await after(100);
    expect(asked, "also after it gave up").toHaveLength(7);
    handles.splice(0).forEach((h) => h.dispose?.());
    expect(said()).toEqual([]);
    await after(60_000);
    expect(asked).toHaveLength(7);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("moving the map does not make it more: it waits as before, and after that asks once for each place", async () => {
    answer = () => down();
    const { move } = draw();
    const at = (n: number): View => ({ extent: [n * 2000, 0, n * 2000 + 1000, 1000], resolution: 10 });
    for (let n = 1; n <= 40; n++) {
      move(at(n));
      await after(50);
    }
    expect(asked.length, "in 2 s").toBeLessThanOrEqual(3);
    await after(60_000);
    const before = asked.length;
    expect(before).toBe(5);
    status.clear(status.list()[0]!.id); // the user closes the message, and moves on
    move(at(50));
    await after(100);
    expect(asked).toHaveLength(before + 1);
    expect(said(), "and is told again").toEqual(["A: could not load (HTTP 500)"]);
    status.clear(status.list()[0]!.id);
    move(at(51)); // too soon to ask again, but it has not become empty there
    await after(100);
    expect(asked).toHaveLength(before + 1);
    expect(said()).toEqual(["A: could not load (HTTP 500)"]);
    await after(60_000);
    expect(asked).toHaveLength(before + 1);
  });

  it("a click hears why while it waits, wherever the map has moved to", async () => {
    answer = () => down();
    const { handle, move } = draw();
    await after(500);
    const why = { kind: "failed", reason: "the service did not answer (HTTP 500)" };
    expect(handle.dataAt!([500, 500])).toEqual(why);
    move(BESIDE);
    await after(100);
    expect(handle.dataAt!([2500, 500])).toEqual(why);
  });

  it("and works again: every place is there, and nothing is said any more", async () => {
    let fails = 2;
    answer = () => (fails-- > 0 ? down() : ok([1]));
    const { handle, move } = draw();
    await after(10_000);
    expect(asked).toHaveLength(3);
    expect(said()).toEqual([]);
    expect(handle.dataAt!([500, 500])).toBeUndefined();
    fails = 1;
    move(BESIDE);
    await after(1500);
    expect(asked, "the pauses start short again").toHaveLength(5);
    expect(said()).toEqual([]);
  });
});

describe("a service that never answers", () => {
  it("is not said to load for ever: it failed when nothing came for 15 s, and is asked again", async () => {
    answer = () => new Promise(() => {});
    const { handle } = draw();
    await after(14_000);
    expect(said()).toEqual(["Loading A…"]);
    await after(1100);
    expect(said()).toEqual(["A: could not load (nothing within 15 s). Trying again…"]);
    expect(handle.dataAt!([500, 500])).toMatchObject({
      reason: "the service did not answer (nothing within 15 s)",
    });
    await after(120_000);
    expect(asked).toHaveLength(5);
    expect(said()).toEqual(["A: could not load (nothing within 15 s)"]);
  });
});

describe("a service that sends only a part", () => {
  const PART = "A: showing the first 2 features here; zoom in for the rest";

  it("is asked again closer in, where all of it may come, and says so again further out", async () => {
    answer = () => ok([10, 900], { exceededTransferLimit: true });
    const { handle, ids, move } = draw();
    await after(1000);
    expect(asked, "once is enough for one place").toHaveLength(1);
    expect(said()).toEqual([PART]);
    answer = () => ok([10, 20, 30]);
    move(NEAR);
    await after(1000);
    expect(asked).toHaveLength(2);
    expect(ids()).toEqual([10, 20, 30, 900]);
    expect(said()).toEqual([]);
    expect(handle.dataAt!([50, 50]), "all is known here").toBeUndefined();
    expect(handle.dataAt!([500, 500])).toMatchObject({ kind: "failed" });
    move(WIDE);
    await after(1000);
    move(NEAR);
    await after(1000);
    expect(asked, "what is known is not asked again").toHaveLength(2);
    move(WIDE);
    await after(1000);
    expect(said()).toEqual([PART]);
  });

  it("keeps saying so while a part is in view, and not for a layer that is hidden", async () => {
    answer = () => ok([10, 900], { exceededTransferLimit: true });
    const { move, show } = draw();
    await after(1000);
    // Not a message that passes by: the map would then look complete.
    expect(status.list()).toMatchObject([{ text: PART, standing: true }]);
    show(false);
    await after(1000);
    expect(said()).toEqual([]);
    show(true);
    await after(1000);
    expect(said()).toEqual([PART]);
    answer = () => ok([10, 20]);
    move(NEAR);
    await after(1000);
    expect(said()).toEqual([]);
  });

  it("does not say so while the map leaves the layer out, and again when it is drawn, unasked", async () => {
    // What OpenLayers does to a layer in and outside its zoom range: it renders or unrenders it.
    vi.spyOn(Layer.prototype, "render").mockReturnValue(null);
    answer = () => ok([10, 900], { exceededTransferLimit: true });
    const layer = draw().handle.layer as VectorLayer<VectorSource>;
    await after(1000);
    layer.unrender();
    await after(1000);
    expect(said()).toEqual([]);
    // Back where it was, OpenLayers has nothing to load.
    layer.render({} as never, document.createElement("div"));
    await after(1000);
    expect(said()).toEqual([PART]);
    expect(asked).toHaveLength(1);
  });

  it("is asked again closer in as often as it takes, but not for moving about", async () => {
    answer = () => ok([10, 900], { exceededTransferLimit: true });
    const { move } = draw();
    await after(1000);
    move({ extent: [0, 0, 500, 500], resolution: 5 });
    await after(1000);
    expect(asked).toHaveLength(2);
    move({ extent: [10, 10, 490, 490], resolution: 5 });
    await after(1000);
    expect(asked).toHaveLength(2);
    move(NEAR);
    await after(1000);
    expect(asked).toHaveLength(3);
  });

  it("is asked again for a closer view that came while it was still sending", async () => {
    let give!: (r: Response) => void;
    answer = () => new Promise((r) => (give = r));
    const { ids, move } = draw();
    await after(100);
    move(NEAR);
    await after(100);
    expect(asked).toHaveLength(1);
    answer = () => ok([20]);
    give(ok([], { exceededTransferLimit: true }));
    await after(100);
    expect(asked).toHaveLength(2);
    expect(ids()).toEqual([20]);
  });

  it("does not draw features twice that have no id", async () => {
    const bare = (xs: number[], over = {}) =>
      ok([], {
        objectIdFieldName: undefined,
        features: xs.map((x) => ({ attributes: { x }, geometry: { x, y: x } })),
        ...over,
      });
    answer = () => bare([10, 900], { exceededTransferLimit: true });
    const { handle, move } = draw();
    await after(100);
    answer = () => bare([10, 20]);
    move(NEAR);
    await after(100);
    const all = (handle.layer as VectorLayer<VectorSource>).getSource()!.getFeatures();
    expect(all.map((f) => f.get("x") as number).sort((a, b) => a - b)).toEqual([10, 20, 900]);
  });
});
