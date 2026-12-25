// What repainted layers remember, with two portals on the page and two keys.
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Answer } from "../../core/answer";
import { HttpError } from "./readPixels";
import type { AppConfig, LayerConfig, LayerInstance } from "../../core/types";
import { standardSources } from "../../features/standardSources";
import { createRegistry } from "../../ui/registry";
import { ask, type IdentifyRequest, type PointValue, type ValueProvider } from "../identify";
import { dayWindow } from "../../time/window";

vi.mock("./readPixels", async (original) => ({
  ...(await original<object>()),
  fetchPixels: () => picture(),
}));
/** One colour all over: the class of 0 to 0.15. */
const oneColour = async () => ({
  width: 256,
  height: 256,
  data: new Uint8ClampedArray(256 * 256 * 4).map((_, i) => [45, 0, 28, 255][i % 4]!),
});
let picture: () => Promise<unknown>;

const COLORMAP = `<ColorMap><Entries>
  <ColorMapEntry rgb="45,0,28" transparent="false" value="[0.00,0.15)" ref="2"/></Entries></ColorMap>`;
const cfg = {
  id: "a",
  title: "A",
  source: {
    type: "gibs-wmts",
    url: "https://open.test/wmts",
    layer: "L",
    maxZoom: 2,
    colormap: "https://open.test/colormaps/a.xml",
    time: { step: "P1D" },
  },
} as unknown as LayerConfig;

/** A portal whose user has this key: what it says the value is. */
function portal(key: string) {
  const provider = createRegistry([standardSources()])
    .identify()
    .find((p) => p.id === "gibs-value") as ValueProvider;
  const request = {
    app: { hosts: { "open.test": { cors: true } } } as unknown as AppConfig,
    cfg,
    inst: { uid: "u", id: "a", opacity: 1, visible: true } as LayerInstance,
    when: dayWindow("2026-12-10"),
    lonLat: [10, 20],
    signal: new AbortController().signal,
  } as unknown as IdentifyRequest;
  return async (withKey = key) =>
    ((await ask(provider, { ...request, keyed: (url) => `${url}?key=${withKey}` })) as Answer<PointValue>)
      .kind;
}

let asked: string[];
beforeEach(() => {
  asked = [];
  picture = oneColour;
  vi.stubGlobal("fetch", async (url: string) => {
    asked.push(new URL(url).searchParams.get("key") ?? "");
    await Promise.resolve();
    return url.endsWith("key=good")
      ? new Response(COLORMAP)
      : new Response("this key is not known", { status: 403 });
  });
  return () => vi.unstubAllGlobals();
});

describe("the colour map", () => {
  it("one portal's failed request is not another's, also while it runs", async () => {
    const [one, two] = [portal("bad"), portal("good")];
    expect(await Promise.all([one(), two()])).toEqual(["failed", "ok"]);
    expect(asked).toEqual(["bad", "good"]);
  });

  it("what one portal got with its key is not given to another", async () => {
    const [one, two] = [portal("good"), portal("bad")];
    expect(await one()).toBe("ok");
    expect(await two()).toBe("failed");
  });

  it("is asked for once in a portal, again after a failure, and again with another key", async () => {
    const one = portal("good");
    await Promise.all([one(), one()]);
    await one();
    expect(asked).toEqual(["good"]);
    expect([await one("bad"), await one("bad")]).toEqual(["failed", "failed"]);
    expect(asked).toEqual(["good", "bad", "bad"]);
  });
});

describe("the value at a point", () => {
  const says = (status: number) => {
    picture = () => Promise.reject(new HttpError(status, ""));
    return portal("good")();
  };
  it("is no data for a picture that does not exist, as on the map, and a failure for any other error", async () => {
    expect(await says(404)).toBe("none");
    expect([await says(500), await says(403)]).toEqual(["failed", "failed"]);
  });
});
