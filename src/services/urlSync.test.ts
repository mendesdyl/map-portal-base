// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createStore } from "../core/store";
import { addLayer, setView, setWhen, updateLayer } from "../core/actions";
import type { AppState } from "../core/types";
import { testConfig } from "../url/fixtures/testConfig";
import { startUrlSync, stateFromUrl } from "./urlSync";
import { dayWindow } from "../time/window";

const config = testConfig();
const lookup = (id: string) => config.layers.get(id);
const defaults: AppState = {
  view: { center: [-68, 23], zoom: 3 },
  when: dayWindow("2026-12-12"),
  basemap: config.app.defaultBasemap,
  layers: [],
  selected: null,
};

describe("url sync", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    window.history.replaceState(null, "", "/portal/");
  });
  afterEach(() => vi.useRealTimers());

  it("starts from defaults when the URL has no state, otherwise from the URL", () => {
    expect(stateFromUrl("", defaults, config)).toBe(defaults);
    const s = stateFromUrl(
      "?l=level&d=2026-12-01",
      { ...defaults, layers: [{ uid: "x", id: "temp", opacity: 1, visible: true }] },
      config,
    );
    expect(s.layers.map((l) => l.id)).toEqual(["level"]);
    expect(s.when).toEqual(dayWindow("2026-12-01"));
  });

  it("normalizes a legacy URL on start without adding history", () => {
    window.history.replaceState(null, "", "/portal/?layer1=LEVELc&lat=10&lon=20&z=4&date=20261201");
    const len = window.history.length;
    const store = createStore(stateFromUrl(window.location.search, defaults, config));
    const stop = startUrlSync(store, config);
    expect(window.location.search).toBe("?v=20,10,4&d=2026-12-01&l=level");
    expect(window.location.pathname).toBe("/portal/");
    expect(window.history.length).toBe(len);
    stop();
  });

  it("pushes for layer/date changes, replaces for view changes, debounced", () => {
    const store = createStore(defaults);
    const stop = startUrlSync(store, config, { delayMs: 250 });
    const len = window.history.length;
    store.update((s) => setView(s, { center: [1, 2], zoom: 4 }));
    vi.advanceTimersByTime(300);
    expect(window.location.search).toBe("?v=1,2,4&d=2026-12-12");
    expect(window.history.length).toBe(len);

    store.update((s) => addLayer(s, lookup, "level"));
    const uid = store.get().layers[0]!.uid;
    for (let o = 90; o >= 50; o -= 10) store.update((s) => updateLayer(s, uid, { opacity: o / 100 }));
    vi.advanceTimersByTime(300);
    expect(window.location.search).toBe("?v=1,2,4&d=2026-12-12&l=level:o=50");
    expect(window.history.length).toBe(len + 1);
    stop();
  });

  it("restores state on popstate, keeping uids of surviving layers", async () => {
    const store = createStore(defaults);
    const stop = startUrlSync(store, config, { delayMs: 0 });
    store.update((s) => addLayer(s, lookup, "level"));
    vi.advanceTimersByTime(1);
    const levelUid = store.get().layers[0]!.uid;
    store.update((s) => setWhen(addLayer(s, lookup, "temp"), dayWindow("2026-12-01")));
    vi.advanceTimersByTime(1);
    expect(store.get().layers).toHaveLength(2);

    window.history.back();
    await vi.waitFor(() => expect(store.get().layers).toHaveLength(1));
    expect(store.get().layers[0]!.uid).toBe(levelUid);
    expect(store.get().when).toEqual(dayWindow("2026-12-12"));
    // Restoring must not write a new entry.
    vi.advanceTimersByTime(300);
    expect(window.location.search).toBe("?v=-68,23,3&d=2026-12-12&l=level");
    stop();
  });
});
