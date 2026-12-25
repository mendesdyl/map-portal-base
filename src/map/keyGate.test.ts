import { describe, expect, it, vi } from "vitest";
import { buildConfig } from "../core/config";
import { createStore } from "../core/store";
import type { AppConfig, AppState, LayerConfig, ServiceConfig } from "../core/types";
import { createServiceKeys } from "../services/serviceKeys";
import { createStatusBus } from "../services/status";
import { encodeState } from "../url/codec";
import { createKeyGate } from "./keyGate";
import type { LayerContext } from "./registry";
import { dayWindow } from "../time/window";

const keyed: ServiceConfig = {
  id: "test-svc",
  name: "Test service",
  url: "https://keyed.example.test/",
  key: {
    label: "API key",
    helpUrl: "https://keyed.example.test/",
    in: "query",
    name: "api_key",
    hosts: ["keyed.example.test"],
  },
};
const layer = (id: string, service?: string) =>
  ({
    id,
    title: id,
    group: "g",
    kind: "data",
    status: "active",
    ...(service ? { service } : {}),
    source: { type: "xyz-time", url: "https://keyed.example.test/{z}" },
  }) as unknown as LayerConfig;

function setup() {
  const app = {
    hosts: {},
    basemaps: [],
    defaultBasemap: "b",
    view: { minZoom: 1, maxZoom: 14 },
  } as unknown as AppConfig;
  const config = {
    ...buildConfig(app, [layer("locked", "test-svc"), layer("open")], [], []),
    services: new Map([[keyed.id, keyed]]),
  };
  const store = createStore<AppState>({
    view: { center: [0, 0], zoom: 3 },
    when: dayWindow("2026-01-01"),
    basemap: "b",
    layers: [
      { uid: "a", id: "locked", opacity: 1, visible: true },
      { uid: "b", id: "open", opacity: 1, visible: true },
    ],
    selected: "a",
  });
  const keys = createServiceKeys(null);
  const status = createStatusBus(5, (t) => keys.redact(t, config.services));
  const askForKey = vi.fn();
  const health = vi.fn();
  const gate = createKeyGate({ config, store, keys, status, askForKey });
  const ctx = { ...gate, health } as unknown as LayerContext;
  const url = (id: string, uid: string) =>
    ctx.withKey?.(config.layers.get(id) as LayerConfig, "https://keyed.example.test/1", uid);
  return { config, store, keys, status, askForKey, health, url };
}

describe("key gate", () => {
  it("leaves layers of services without a key alone", () => {
    const { url, status } = setup();
    expect(url("open", "b")).toBe("https://keyed.example.test/1");
    expect(status.list()).toEqual([]);
  });

  it("requests nothing without the key, says so once, and reports failures", async () => {
    const { url, status, health, askForKey } = setup();
    expect(url("locked", "a")).toBeUndefined();
    expect(url("locked", "a")).toBeUndefined();
    await Promise.resolve();
    expect(health.mock.calls).toEqual([
      ["a", "fail"],
      ["a", "fail"],
    ]);
    expect(status.list()).toHaveLength(1);
    expect(status.list()[0]).toMatchObject({ level: "info", text: "Test service needs your own key" });
    status.list()[0]?.action?.run();
    expect(askForKey).toHaveBeenCalledWith(keyed);
  });

  it("rebuilds only that service's layers when the key changes, and removes the message", () => {
    const { url, status, keys, store } = setup();
    url("locked", "a");
    keys.set(keyed, "made-up-key-1234");
    const [locked, open] = store.get().layers;
    expect(locked?.uid).not.toBe("a");
    expect(store.get().selected).toBe(locked?.uid);
    expect(open?.uid).toBe("b");
    expect(status.list()).toEqual([]);
    expect(url("locked", locked?.uid ?? "")).toBe("https://keyed.example.test/1?api_key=made-up-key-1234");
    keys.remove(keyed.id);
    expect(store.get().layers[0]?.uid).not.toBe(locked?.uid);
  });

  it("shows one message per service, until the last of its layers is gone", () => {
    const { url, status, store } = setup();
    store.update((s) => ({
      ...s,
      layers: [...s.layers, { uid: "c", id: "locked", opacity: 1, visible: true }],
    }));
    url("locked", "a");
    url("locked", "c");
    expect(status.list()).toHaveLength(1);
    store.update((s) => ({ ...s, layers: s.layers.filter((l) => l.uid !== "a") }));
    expect(status.list()).toHaveLength(1);
    store.update((s) => ({ ...s, layers: s.layers.filter((l) => l.uid !== "c") }));
    expect(status.list()).toEqual([]);
  });

  it("keeps the key out of the URL state and out of status messages", () => {
    const { config, store, keys, status } = setup();
    keys.set(keyed, "made-up-key-1234");
    const query = encodeState(store.get(), config);
    expect(query).toContain("l=locked");
    expect(query).not.toContain("made-up-key");
    status.push({ level: "error", text: "GET https://keyed.example.test/1?api_key=made-up-key-1234 failed" });
    expect(status.list()[0]?.text).toBe("GET https://keyed.example.test/1?api_key=[key] failed");
  });
});
