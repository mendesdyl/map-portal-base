// @vitest-environment happy-dom
// What the user's own layers leave behind when their portal goes.
import OlMap from "ol/Map";
import { get as projection } from "ol/proj";
import type VectorLayer from "ol/layer/Vector";
import type VectorSource from "ol/source/Vector";
import View from "ol/View";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Config } from "../core/types";
import { STORAGE_KEY } from "../services/userDataStore";
import type { MapApi } from "./createMap";
import { initUserData, type UserDataDeps } from "./userData";

const saved = JSON.stringify({
  layers: [
    {
      id: "a",
      title: "A",
      kind: "arcgis-features",
      visible: true,
      url: "https://data.test/A/FeatureServer",
    },
  ],
});

/** A portal with one feature service of the user's own, on a map that asks for one area. */
function portal(answer: () => Promise<Response>) {
  const signals: AbortSignal[] = [];
  vi.stubGlobal("fetch", (_url: string, init: RequestInit) => {
    signals.push(init.signal!);
    return answer();
  });
  const gone = new AbortController();
  const map = new OlMap({ view: new View({ center: [0, 0], zoom: 2 }) });
  initUserData({ map, scope: { signal: gone.signal, hears: () => false } } as unknown as MapApi, {
    config: {
      app: { modules: {}, hosts: {} },
      userData: {
        colors: [{ id: "a", value: "#000000" }],
        icons: [],
        marker: { lineWidth: 2 },
        limits: { maxStoredBytes: 1e6, maxFeatures: 10, maxFileBytes: 1e6 },
      },
    } as unknown as Config,
    status: () => {},
    clearStatus: () => {},
    storage: {
      getItem: (k: string) => (k === STORAGE_KEY ? saved : null),
      setItem: () => {},
      removeItem: () => {},
    },
  } satisfies UserDataDeps);
  const source = (map.getLayers().item(0) as VectorLayer<VectorSource>).getSource()!;
  const ask = () => source.loadFeatures([0, 0, 1000, 1000], 10, projection("EPSG:3857")!);
  ask();
  return { signals, dispose: () => gone.abort() };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("a portal that is disposed of", () => {
  it("stops the request of a feature service that is still loading", () => {
    const p = portal(() => new Promise(() => {}));
    expect(p.signals.map((s) => s.aborted)).toEqual([false]);
    p.dispose();
    expect(p.signals.map((s) => s.aborted)).toEqual([true]);
  });

  it("forgets the next try of one that failed", async () => {
    vi.useFakeTimers();
    const p = portal(() => Promise.resolve(new Response("", { status: 500 })));
    await vi.advanceTimersByTimeAsync(0);
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    p.dispose();
    expect(vi.getTimerCount()).toBe(0);
  });
});
