// @vitest-environment happy-dom
// What the popup says about every service it asked, whatever they answer and in whatever order.
import OlMap from "ol/Map";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { answerOf, failed, type Answer } from "../../core/answer";
import { createStore } from "../../core/store";
import type { AppConfig, AppState, Config, LayerConfig, ServiceConfig } from "../../core/types";
import type { HitFeature } from "../../map/featureHits";
import type { FeatureProvider, IdentifyRequest, PointValue, ValueProvider } from "../../map/identify";
import type { PointEvent } from "../../map/pointQuery";
import { createActiveSources } from "../../services/activeSources";
import { createScope } from "../../services/scope";
import { createServiceKeys } from "../../services/serviceKeys";
import type { AppContext } from "../context";
import { createRegistry, type PortalApi } from "../registry";
import { MpPointPopup } from "./mp-point-popup";
import { dayWindow } from "../../time/window";

const WAIT_MS = 3000;
const LIMIT_MS = 9000;
const at: PointEvent = { lonLat: [10, 20], source: "click", pixel: [5, 5], resolution: 1000 };
const layer = (id: string, over: Partial<LayerConfig> = {}): LayerConfig =>
  ({
    id,
    title: id.toUpperCase(),
    source: { type: "test", url: "https://open.test/x" },
    popup: { title: ["{name}"] },
    ...over,
  }) as unknown as LayerConfig;
const named = (name: string): Answer<HitFeature> =>
  answerOf([{ id: name, props: { name }, olGeometry: null } as unknown as HitFeature]);

/** Answers that come when the test says so, by layer id. */
function byHand() {
  const waiting = new Map<string, { give(a: unknown): void; fail(e: unknown): void }>();
  const asked: IdentifyRequest[] = [];
  const provider: FeatureProvider = {
    id: "service",
    gives: "features",
    applies: (cfg) => cfg.source.type === "test",
    identify(request) {
      asked.push(request);
      return new Promise((give, fail) => waiting.set(request.cfg.id, { give: give as never, fail }));
    },
  };
  const of = (id: string) => waiting.get(id)!;
  return { provider, asked, of };
}

let abort: AbortController;
beforeEach(() => {
  vi.useFakeTimers();
  abort = new AbortController();
});
afterEach(() => {
  abort.abort();
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function popupWith(
  setup: (api: PortalApi) => void,
  layers: LayerConfig[],
  { hidden = [], services = [] }: { hidden?: string[]; services?: ServiceConfig[] } = {},
) {
  const root = document.createElement("div");
  document.body.append(root);
  const config = {
    app: {
      hosts: {},
      fallback: { failures: 3, timeoutMs: LIMIT_MS },
      ui: { featurePopup: { queryWaitMs: WAIT_MS } },
    } as unknown as AppConfig,
    layers: new Map(layers.map((l) => [l.id, l])),
    services: new Map(services.map((s) => [s.id, s])),
  } as unknown as Config;
  // Drawn bottom to top, so the first of the list is the top one.
  const instances = [...layers].reverse().map(({ id }) => ({
    uid: id,
    id,
    opacity: 1,
    visible: !hidden.includes(id),
  }));
  const keys = createServiceKeys(null);
  const ctx = {
    config,
    store: createStore({ when: dayWindow("2026-12-10"), layers: instances } as unknown as AppState),
    registry: createRegistry([{ id: "test", setup }]),
    active: createActiveSources(),
    keys,
    map: { map: new OlMap({ target: root.appendChild(document.createElement("div")) }) },
    scope: createScope(root, abort.signal),
  } as unknown as AppContext;
  const popup = new MpPointPopup();
  popup.ctx = ctx;
  root.append(popup);
  await popup.updateComplete;
  /** The lines and items on show; "" when it is closed. */
  const text = async () => {
    await vi.advanceTimersByTimeAsync(0);
    await popup.updateComplete;
    const parts = popup.shadowRoot!.querySelectorAll(".popup p, .popup li");
    return [...parts].map((el) => (el.textContent ?? "").replace(/\s+/g, " ").trim()).join(" | ");
  };
  void popup.open(at);
  return { popup, text, ctx, keys };
}

describe("what the popup says about each service", () => {
  it("lists all of them from the start, then what each one answered", async () => {
    const { provider, of } = byHand();
    const drawn: FeatureProvider = {
      id: "drawn",
      gives: "features",
      applies: (cfg) => cfg.id === "drawn",
      identify: () => named("Alpha"),
    };
    const { text } = await popupWith(
      (api) => {
        api.identify(provider);
        api.identify(drawn);
      },
      [layer("a"), layer("b"), layer("c"), layer("drawn", { source: { type: "other" } as never })],
    );
    expect(await text()).toBe("Checking A, B, C… | DRAWN Alpha");
    of("b").give({ kind: "none" });
    expect(await text()).toBe("Checking A, C… | Nothing here: B | DRAWN Alpha");
    of("c").fail(new Error("HTTP 503"));
    expect(await text()).toBe(
      "Checking A… | Nothing here: B | C: the service did not answer (HTTP 503) | DRAWN Alpha",
    );
    await vi.advanceTimersByTimeAsync(LIMIT_MS);
    expect(await text()).toBe(
      "Nothing here: B | A: the service did not answer (nothing within 9 s) | " +
        "C: the service did not answer (HTTP 503) | DRAWN Alpha",
    );
  });

  it("says of which hours or days it is that there is nothing", async () => {
    const { provider, of } = byHand();
    const timed = (time: object) => ({ source: { type: "test", time } }) as unknown as Partial<LayerConfig>;
    const { text } = await popupWith(
      (api) => api.identify(provider),
      [
        layer("a", timed({ step: "PT10M", window: { minute: { min: 10, max: 1440 } } })),
        layer("b", timed({ step: "P1D" })),
        layer("c"),
        layer("d"),
      ],
    );
    of("d").give(named("Alpha"));
    for (const id of ["a", "b", "c"]) of(id).give({ kind: "none" });
    expect(await text()).toContain("Nothing here: A (24 hours to 2026-12-10 23:59 UTC), B (2026-12-10), C |");
  });

  it("a late answer that opens it does not make the others look like nothing here", async () => {
    const { provider, of } = byHand();
    const { text } = await popupWith((api) => api.identify(provider), [layer("a"), layer("b"), layer("c")]);
    of("c").give({ kind: "none" });
    expect(await text()).toBe(""); // nothing to say yet
    of("a").give(named("Alpha"));
    expect(await text()).toContain("Checking B… | Nothing here: C");
    expect(await text()).toContain("A Alpha");
    await vi.advanceTimersByTimeAsync(LIMIT_MS);
    expect(await text()).toContain("B: the service did not answer (nothing within 9 s)");
  });

  it("opens after the wait when no service has answered, and says how it ends", async () => {
    const { provider, of } = byHand();
    const { text } = await popupWith((api) => api.identify(provider), [layer("a"), layer("b")]);
    await vi.advanceTimersByTimeAsync(WAIT_MS - 1);
    expect(await text()).toBe("");
    await vi.advanceTimersByTimeAsync(1);
    expect(await text()).toBe("Checking A, B…");
    of("a").give({ kind: "none" });
    of("b").give({ kind: "none" });
    expect(await text()).toBe("Nothing here: A, B");
  });

  it("opens nothing when all say soon that there is nothing", async () => {
    const { provider, of } = byHand();
    const { text } = await popupWith((api) => api.identify(provider), [layer("a"), layer("b")]);
    of("a").give({ kind: "none" });
    of("b").give({ kind: "none" });
    await vi.advanceTimersByTimeAsync(LIMIT_MS);
    expect(await text()).toBe("");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("gives a value that never comes the same end, and leaves no clock running once closed", async () => {
    const silent: ValueProvider = {
      id: "value",
      gives: "value",
      applies: () => true,
      identify: () => new Promise<Answer<PointValue>>(() => {}),
    };
    const { popup, text } = await popupWith((api) => api.identify(silent), [layer("a")]);
    expect(await text()).toContain("Loading…");
    await vi.advanceTimersByTimeAsync(LIMIT_MS);
    expect(await text()).toContain("the service did not answer (nothing within 9 s)");
    void popup.open(at);
    await vi.advanceTimersByTimeAsync(10);
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    popup.close(false);
    await vi.advanceTimersByTimeAsync(100); // the map draws once more
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each<["features" | "value", Answer<unknown>, Answer<unknown>]>([
    ["features", named("111"), named("222")],
    ["value", answerOf([{ value: 111 }]), answerOf([{ value: 222 }])],
  ])("a late answer to an earlier click is dropped: %s", async (gives, old, own) => {
    // The popup is open from the start: it is for a value, and for a feature beside the late one.
    const { provider, asked, of } = byHand();
    const { popup, text } = await popupWith(
      (api) => {
        api.identify({ ...provider, gives } as FeatureProvider);
        api.identify({
          id: "drawn",
          gives: "features",
          applies: (cfg) => cfg.id === "drawn",
          identify: () => named("Beside"),
        });
      },
      [layer("a"), ...(gives === "value" ? [] : [layer("drawn", { source: { type: "other" } as never })])],
    );
    const before = await text();
    const first = of("a");
    void popup.open({ ...at, lonLat: [30, 40] });
    expect(await text()).toBe(before);
    expect(asked.map((r) => r.signal.aborted)).toEqual([true, false]);
    first.give(old);
    expect(await text()).toBe(before); // still waiting for the second click's answer
    of("a").give(own);
    await text();
    popup.shadowRoot!.querySelector<HTMLElement>('[aria-label="Previous item"]')?.click();
    expect(await text()).toContain("222");
    expect(await text()).not.toContain("111");
  });

  it("an earlier click's answer does not open the popup, nor change one that has its answer", async () => {
    const { provider, of } = byHand();
    const { popup, text } = await popupWith((api) => api.identify(provider), [layer("a"), layer("b")]);
    const first = { a: of("a"), b: of("b") };
    void popup.open({ ...at, lonLat: [30, 40] });
    first.a.give(named("Old"));
    expect(await text()).toBe("");
    of("a").give(named("New"));
    of("b").give({ kind: "none" });
    const now = await text();
    expect(now).toContain("New");
    first.b.give(named("Old"));
    await vi.advanceTimersByTimeAsync(LIMIT_MS);
    expect(await text()).toBe(now);
  });

  it("does not say there is nothing where the layer has another answer", async () => {
    const { provider, of } = byHand();
    const value: ValueProvider = {
      id: "value",
      gives: "value",
      applies: () => true,
      identify: () => answerOf<PointValue>([{ value: 7 }]),
    };
    const { text } = await popupWith(
      (api) => {
        api.identify(provider);
        api.identify(value);
      },
      [layer("a")],
    );
    of("a").give({ kind: "none" });
    expect(await text()).toBe("A 7 From open.test");
  });
});

describe("a provider that does not know", () => {
  const says = (id: string, answer: object): FeatureProvider => ({
    id,
    gives: "features",
    applies: () => true,
    identify: () => answer as Answer<HitFeature>,
  });
  const unknown = says("unknown", { kind: "unknown" });
  it("opens nothing by itself, and is not named", async () => {
    const { popup, text } = await popupWith((api) => api.identify(unknown), [layer("a")]);
    expect(popup.point).toBeNull();
    expect(await text()).toBe("");
  });
  it("does not take the word from one that does", async () => {
    const { text } = await popupWith(
      (api) => {
        api.identify(unknown);
        api.identify(says("none", { kind: "none" }));
        api.identify({ ...says("down", failed("the service is down")), applies: (cfg) => cfg.id === "b" });
      },
      [layer("a"), layer("b")],
    );
    expect(await text()).toBe("Nothing here: A | B: the service is down");
  });
  it("closes the box again when that is all there is to say", async () => {
    const { provider, of } = byHand();
    const { popup, text, ctx } = await popupWith((api) => api.identify(provider), [layer("a"), layer("b")]);
    const map = ctx.map.map.getTargetElement()!;
    map.tabIndex = 0;
    await vi.advanceTimersByTimeAsync(WAIT_MS);
    expect(await text()).toBe("Checking A, B…");
    of("a").give({ kind: "unknown" });
    expect(await text()).toBe("Checking B…");
    of("b").give({ kind: "unknown" });
    await text();
    expect(popup.shadowRoot!.querySelector(".popup")).toBeNull();
    expect(document.activeElement).toBe(map); // the box had the focus
  });
  it("leaves the box open for whatever another one says", async () => {
    const { provider, of } = byHand();
    const { text } = await popupWith((api) => api.identify(provider), [layer("a"), layer("b"), layer("c")]);
    await vi.advanceTimersByTimeAsync(WAIT_MS);
    of("a").give({ kind: "unknown" });
    of("b").give({ kind: "none" });
    of("c").give({ kind: "unknown" });
    expect(await text()).toBe("Nothing here: B");
  });
  it("leaves the focus where the user put it", async () => {
    const { provider, of } = byHand();
    const { popup, text } = await popupWith((api) => api.identify(provider), [layer("a")]);
    await vi.advanceTimersByTimeAsync(WAIT_MS);
    expect(await text()).toBe("Checking A…");
    const search = document.body.appendChild(document.createElement("input"));
    search.focus();
    of("a").give({ kind: "unknown" });
    await text();
    expect(popup.point).toBeNull();
    expect(document.activeElement).toBe(search);
  });
  it("does not make the box as wide as one with features", async () => {
    const value: ValueProvider = {
      id: "value",
      gives: "value",
      applies: () => true,
      identify: () => answerOf<PointValue>([{ value: 7 }]),
    };
    const widthWith = async (other: FeatureProvider) => {
      const { popup, text } = await popupWith(
        (api) => {
          api.identify(value);
          api.identify(other);
        },
        [layer("a")],
      );
      await text();
      return popup.shadowRoot!.querySelector<HTMLElement>(".popup")!.style.getPropertyValue("--popup-w");
    };
    expect(await widthWith(unknown)).toBe("");
    expect(await widthWith(says("down", failed("the service is down")))).toMatch(/px$/);
  });
});

it("still opens after its portal was moved to another place on the page", async () => {
  const down: FeatureProvider = {
    id: "down",
    gives: "features",
    applies: () => true,
    identify: () => failed("the service is down"),
  };
  const { popup, text, ctx } = await popupWith((api) => api.identify(down), [layer("a")]);
  popup.close(false);
  expect(await text()).toBe("");
  const root = popup.parentElement!;
  document.body.appendChild(document.createElement("main")).append(root);
  await text();
  const press = () =>
    ctx.map.map.getTargetElement()!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
  press();
  expect(await text()).toBe("A: the service is down");
  popup.close(false);
  popup.remove();
  press();
  expect(popup.point).toBeNull(); // and not when it is gone
});

describe("a provider that breaks", () => {
  const good: FeatureProvider = {
    id: "good",
    gives: "features",
    applies: () => true,
    identify: () => named("Alpha"),
  };
  const boom = (): never => {
    throw new Error("boom");
  };

  it.each<[string, FeatureProvider | ValueProvider]>([
    ["asking whether it applies", { ...good, id: "bad", applies: boom }],
    ["asking for a value", { id: "bad", gives: "value", applies: boom, identify: boom }],
    ["answering", { ...good, id: "bad", identify: boom }],
    ["with an answer that is none", { ...good, id: "bad", identify: () => undefined as never }],
    ["with a value that is none", { ...good, id: "bad", gives: "value", identify: () => ({}) as never }],
    [
      "with features that are none",
      { ...good, id: "bad", identify: () => ({ kind: "ok", items: [null] }) as never },
    ],
  ])("fails for itself alone: %s", async (_what, bad) => {
    const { popup, text } = await popupWith(
      (api) => {
        api.identify(bad);
        api.identify(good);
      },
      [layer("a")],
    );
    expect(await text()).toContain("Alpha");
    const later = () => popup.shadowRoot!.querySelector<HTMLElement>('[aria-label="Next item"]');
    later()?.click(); // values are the last page
    expect(await text()).toContain("the service did not answer");
  });

  it("an address that is relative to the site names no service, and breaks nothing", async () => {
    const value: ValueProvider = {
      id: "value",
      gives: "value",
      applies: () => true,
      identify: () => answerOf<PointValue>([{ value: 7 }]),
    };
    const { text } = await popupWith(
      (api) => api.identify(value),
      [layer("own", { source: { type: "test", url: "/tiles/{z}/{x}/{y}.png" } as never })],
    );
    expect(await text()).toBe("OWN 7");
  });
});

describe("who is asked", () => {
  it("not a hidden layer, and not for features when its popup is off", async () => {
    const { provider, asked } = byHand();
    await popupWith((api) => api.identify(provider), [layer("a"), layer("b"), layer("c", { popup: false })], {
      hidden: ["b"],
    });
    expect(asked.map((r) => r.cfg.id)).toEqual(["a"]);
  });

  it("a reason never shows the user's key", async () => {
    const service = {
      id: "keyed",
      name: "Keyed",
      key: { in: "query", name: "token", hosts: ["open.test"] },
    } as unknown as ServiceConfig;
    const { provider, of } = byHand();
    const { popup, text, keys } = await popupWith(
      (api) => api.identify(provider),
      [layer("a", { service: "keyed" }), layer("b")],
      { services: [service] },
    );
    keys.set(service, "the-users-key");
    void popup.open(at);
    of("a").give(failed("no answer from https://open.test/x?token=the-users-key"));
    expect(await text()).toContain("A: no answer from https://open.test/x?token=");
    expect(await text()).not.toContain("the-users-key");
  });
});

describe("the latest reading", () => {
  const live = { live: { url: "https://readings.test/{name}", parser: "own" } };
  const withLive = (setup: (api: PortalApi) => void) => {
    const provider: FeatureProvider = {
      id: "drawn",
      gives: "features",
      applies: () => true,
      identify: () => named("Alpha"),
    };
    return popupWith(
      (api) => {
        api.identify(provider);
        setup(api);
      },
      [layer("a", { popup: { title: ["{name}"], ...live } as never })],
    );
  };

  it("says when the service did not answer, which is not the same as no recent reading", async () => {
    vi.stubGlobal("fetch", async () => new Response("", { status: 503 }));
    const down = await withLive((api) => api.liveReader("own", () => []));
    expect(await down.text()).toContain("Latest reading: the service did not answer (HTTP 503)");
    vi.stubGlobal("fetch", async () => Response.json({}));
    const quiet = await withLive((api) => api.liveReader("own", () => []));
    expect(await quiet.text()).toContain("No recent reading");
    expect(await quiet.text()).not.toContain("did not answer");
  });

  it("names a reader that no feature brought", async () => {
    const { text } = await withLive(() => {});
    expect(await text()).toContain('Latest reading: this portal has no reader called "own"');
  });
});
