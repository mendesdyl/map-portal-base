import { describe, expect, it } from "vitest";
import type { IdentifyProvider } from "../map/identify";
import { legendOf } from "../services/legend";
import type { LayerConfig } from "../core/types";
import { createRegistry, isRepainted, type Feature, type PortalApi } from "./registry";

const feature = (id: string, setup: (api: PortalApi) => void): Feature => ({ id, setup });
const factory = () => ({ layer: {} as never, update() {} });
const panel = (id: string, key?: string) =>
  ({ id, label: id, icon: "help", tag: `x-${id}`, order: 1, ...(key ? { key } : {}) }) as const;
const tool = (id: string, key?: string) =>
  ({ id, label: id, icon: "help", run() {}, ...(key ? { key } : {}) }) as const;

describe("createRegistry", () => {
  it("holds what the features brought, and nothing for a type nobody knows", () => {
    const r = createRegistry([
      feature("f", (api) => {
        api.source("grid", factory, { repainted: true });
        api.legend("grid", () => ({ caption: "a grid" }));
        api.liveReader("own", () => []);
      }),
    ]);
    expect(r.factory("grid")).toBe(factory);
    expect(legendOf(r.legend("grid"), { cfg: {} } as never).caption).toBe("a grid");
    expect(r.liveReader("own")).toBeTypeOf("function");
    expect(isRepainted(r, { source: { type: "grid" } } as unknown as LayerConfig)).toBe(true);
    expect(isRepainted(r, { source: { type: "other" } } as unknown as LayerConfig)).toBe(false);
    expect([r.factory("other"), r.legend("other"), r.availability("other"), r.liveReader("x")]).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
  });

  it("tells map tools from layer tools, each by order", () => {
    const r = createRegistry([
      feature("f", (api) => {
        api.tool({ ...tool("late"), order: 200 });
        api.tool(tool("usual"));
        api.tool({ ...tool("first"), order: 1, scope: "map" });
        api.tool({ ...tool("row"), scope: "layer", applies: () => true });
      }),
    ]);
    expect(r.mapTools().map((t) => t.id)).toEqual(["first", "usual", "late"]);
    expect(r.layerTools().map((t) => t.id)).toEqual(["row"]);
  });

  it("sorts panels by order, and starts from the base's own address fields", () => {
    const r = createRegistry([
      feature("f", (api) => {
        api.panel({ ...panel("b"), order: 2 });
        api.panel(panel("a"));
        api.urlField({ key: "min", encode: () => undefined, decode: () => null });
      }),
    ]);
    expect(r.panels().map((p) => p.id)).toEqual(["a", "b"]);
    const keys = r.urlFields().map((f) => f.key);
    expect(keys).toEqual(expect.arrayContaining(["o", "p", "min"]));
  });

  const provider: IdentifyProvider = {
    id: "p",
    gives: "value",
    applies: () => true,
    identify: () => ({ kind: "none" }),
  };
  const availability = { type: "grid", check: () => Promise.resolve(null) };
  it.each<[string, (api: PortalApi) => void, string]>([
    ["source type", (api) => api.source("grid", factory), 'source type "grid"'],
    ["legend", (api) => api.legend("grid", () => ({})), 'legend for source type "grid"'],
    ["identify provider", (api) => api.identify(provider), 'identify provider "p"'],
    [
      "availability check",
      (api) => api.availability(availability),
      'availability check for source type "grid"',
    ],
    ["live reader", (api) => api.liveReader("own", () => []), 'live reader "own"'],
    ["tool", (api) => api.tool(tool("home")), 'tool "home"'],
    ["panel", (api) => api.panel(panel("about")), 'panel "about"'],
    ["address field", (api) => api.urlField({ key: "min", encode: () => "", decode: () => null }), '"min"'],
    ["time control", (api) => api.timeControl({ tag: "x-time" }), 'in the place of "the date bar"'],
  ])("refuses the same %s twice, naming it and both features", (_what, add, named) => {
    const twice = () => createRegistry([feature("one", add), feature("two", add)]);
    expect(twice).toThrow(named);
    expect(twice).toThrow(/feature "two".*feature "one"/);
    // Another portal may have it too.
    expect(() => [
      createRegistry([feature("one", add)]),
      createRegistry([feature("one", add)]),
    ]).not.toThrow();
  });

  it("refuses two features with one id, a shortcut that is taken and a field of the base", () => {
    const nothing = () => {};
    expect(() => createRegistry([feature("a", nothing), feature("a", nothing)])).toThrow('feature "a"');
    expect(() =>
      createRegistry([
        feature("a", (api) => api.panel(panel("p", "b"))),
        feature("b", (api) => api.tool(tool("t", "b"))),
      ]),
    ).toThrow('the shortcut "b" is already registered by panel "p"');
    const opacity = { key: "o", encode: () => "", decode: () => null };
    expect(() => createRegistry([feature("a", (api) => api.urlField(opacity))])).toThrow("by the base");
    const odd = { ...opacity, key: "a:b" };
    expect(() => createRegistry([feature("a", (api) => api.urlField(odd))])).toThrow("letters and digits");
  });

  it("takes nothing after setup", () => {
    let kept: PortalApi | undefined;
    createRegistry([feature("late", (api) => (kept = api))]);
    expect(() => kept?.panel(panel("x"))).toThrow('feature "late": register everything inside setup()');
  });
});
