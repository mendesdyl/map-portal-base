// @vitest-environment happy-dom
import type { ImageTile } from "ol";
import type TileLayer from "ol/layer/Tile";
import type XYZ from "ol/source/XYZ";
import { expect, it, vi } from "vitest";
import type { LayerConfig, LayerInstance } from "../../core/types";
import type { LayerContext } from "../registry";
import { repaintedLayer } from "./repaintedTiles";

const SIZE = 256 * 256 * 4;
const cfg = {
  id: "a",
  title: "A",
  source: { type: "own", time: { step: "P1D" } },
  style: { palette: "p", range: [0, 1] },
} as unknown as LayerConfig;
const inst = { uid: "u", id: "a", opacity: 1, visible: true } as LayerInstance;

/** A layer in a portal of its own. `tile()` asks for one tile; `fetched` says with which address. */
function layerOf(path: string, key?: string) {
  const fetched: string[] = [];
  const ctx = {
    app: { hosts: { "open.test": { cors: true } } },
    pools: new Map(),
    palettes: [],
    status: () => 0,
    ...(key ? { withKey: (_: LayerConfig, url: string) => `${url}?key=${key}` } : {}),
  } as unknown as LayerContext;
  const handle = repaintedLayer(cfg, inst, { date: "2026-12-10", time: null } as never, ctx, {
    maxZoom: 3,
    hostUrl: "https://open.test/",
    request: async (_tile, _slot, _style, keyed) => ({
      url: `https://open.test/${path}`,
      decode: () => 0,
      load: async () => {
        fetched.push(keyed(`https://open.test/${path}`));
        return new Uint8ClampedArray(SIZE);
      },
    }),
  });
  const source = (handle.layer as TileLayer<XYZ>).getSource()!;
  const tile = async () => {
    const image = document.createElement("img");
    const fake = {
      getImage: () => image,
      getTileCoord: () => [1, 0, 0],
      addEventListener() {},
      removeEventListener() {},
      setState: vi.fn(),
    };
    source.getTileLoadFunction()(fake as unknown as ImageTile, "https://open.test/#1/0/0");
    await new Promise((done) => setTimeout(done, 5));
  };
  return { tile, fetched };
}

it("keeps a picture for every layer that asks for it", async () => {
  const [one, two] = [layerOf("open"), layerOf("open")];
  await one.tile();
  await one.tile();
  await two.tile();
  expect([one.fetched, two.fetched]).toEqual([["https://open.test/open"], []]);
});

it("keeps a picture that was asked for with a key to the layer that has the key", async () => {
  const [one, two, three] = [
    layerOf("closed", "first"),
    layerOf("closed", "second"),
    layerOf("closed", "first"),
  ];
  await one.tile();
  await one.tile();
  await two.tile();
  await three.tile();
  expect(one.fetched).toEqual(["https://open.test/closed?key=first"]);
  expect(two.fetched).toEqual(["https://open.test/closed?key=second"]);
  expect(three.fetched).toEqual(one.fetched);
});
