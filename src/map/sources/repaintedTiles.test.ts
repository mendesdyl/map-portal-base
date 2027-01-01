// @vitest-environment happy-dom
import type { ImageTile } from "ol";
import type TileLayer from "ol/layer/Tile";
import { TileSourceEvent } from "ol/source/Tile";
import type XYZ from "ol/source/XYZ";
import { describe, expect, it, vi } from "vitest";
import type { LayerConfig, LayerInstance } from "../../core/types";
import { dayWindow } from "../../time/window";
import type { LayerContext } from "../registry";
import { HttpError } from "./readPixels";
import { repaintedLayer, type RepaintedSpec } from "./repaintedTiles";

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

describe("a layer without a single tile", () => {
  /** What the portal says when its only tile, or the one beside `loaded` that came, ends like this. */
  async function told(
    load: () => Promise<Uint8ClampedArray<ArrayBuffer>>,
    tiling?: RepaintedSpec["tiling"],
    loaded = 0,
  ) {
    const status = vi.fn();
    const ctx = {
      app: { hosts: { "open.test": { cors: true } } },
      pools: new Map(),
      palettes: [],
      status,
    } as unknown as LayerContext;
    const handle = repaintedLayer(cfg, inst, dayWindow("2026-12-10"), ctx, {
      maxZoom: 3,
      ...(tiling ? { tiling } : {}),
      hostUrl: "https://open.test/",
      request: async () => ({ url: `https://open.test/${Math.random()}`, decode: () => 0, load }),
    });
    const source = (handle.layer as TileLayer<XYZ>).getSource()!;
    const image = document.createElement("img");
    await new Promise<void>((ended) => {
      const tile = {
        getImage: () => image,
        getTileCoord: () => [1, 0, 0],
        addEventListener() {},
        removeEventListener() {},
        setState() {
          source.dispatchEvent(new TileSourceEvent("tileloaderror", tile));
          ended();
        },
      } as unknown as ImageTile;
      const others = Array.from({ length: loaded }, () => ({}) as ImageTile);
      for (const t of [tile, ...others]) source.dispatchEvent(new TileSourceEvent("tileloadstart", t));
      for (const t of others) source.dispatchEvent(new TileSourceEvent("tileloadend", t));
      source.getTileLoadFunction()(tile, "https://open.test/#1/0/0");
    });
    return status.mock.lastCall?.[0] as { text: string; noData?: object };
  }

  it("has no data when the service has no such tile, and has failed for every other reason", async () => {
    const missing = await told(() => Promise.reject(new HttpError(404, "")));
    expect(missing.text).toBe("A: No data for 2026-12-10");
    expect(missing.noData).toEqual({ layerId: "a", when: dayWindow("2026-12-10") });
    // A feature reads its tiles itself, and says so with a status on its error.
    const own = Object.assign(new Error("nothing"), { status: 404 });
    expect((await told(() => Promise.reject(own))).text).toBe("A: No data for 2026-12-10");
    const broken = await told(() => Promise.reject(new HttpError(500, "")));
    expect(broken).toMatchObject({ text: "A: could not load (HTTP 500)" });
    expect(broken.noData).toBeUndefined();
  });

  it("says that parts failed when others came, but not for a tile that the service does not have", async () => {
    const broken = await told(() => Promise.reject(new HttpError(500, "")), undefined, 2);
    expect(broken).toMatchObject({ level: "error", text: "A: parts of it could not load (HTTP 500)" });
    const gap = await told(() => Promise.reject(new HttpError(404, "")), undefined, 2);
    expect(gap.text).toBe("Loading A…"); // and then it is cleared
  });

  it("has failed when the pictures are of another size than its tiles", async () => {
    const picture = async () => new Uint8ClampedArray(SIZE);
    const { text, noData } = await told(picture, { projection: "EPSG:4326", tileSize: 512 });
    expect([text, noData]).toEqual(["A: could not load (not a map tile of 512 by 512)", undefined]);
  });
});

it("says that parts could not load for as long as a failed tile of what is shown is missing", async () => {
  /** What each tile, by z/x/y, is answered with: a status that is an error, or else its picture. */
  const down = new Map<string, number>();
  let said = "";
  const ctx = {
    app: { hosts: { "open.test": { cors: true } } },
    pools: new Map(),
    palettes: [],
    status: ({ text }: { text: string }) => (said = text),
    clearStatus: () => (said = ""),
  } as unknown as LayerContext;
  const handle = repaintedLayer(cfg, inst, dayWindow("2026-12-10"), ctx, {
    maxZoom: 3,
    hostUrl: "https://open.test/",
    request: async ({ z, x, y }) => ({
      url: `https://open.test/${Math.random()}`,
      decode: () => 0,
      load: async () => {
        const status = down.get(`${z}/${x}/${y}`);
        if (status) throw new HttpError(status, "");
        return new Uint8ClampedArray(SIZE);
      },
    }),
  });
  const source = (handle.layer as TileLayer<XYZ>).getSource()!;
  /** The map asks for these tiles together, and they all end. */
  const draw = async (...places: string[]) => {
    const tiles = places.map((place) => {
      let failed = false;
      const image = document.createElement("img");
      const tile = {
        getImage: () => image,
        getTileCoord: () => place.split("/").map(Number),
        addEventListener() {},
        removeEventListener() {},
        setState: () => void (failed = true),
      } as unknown as ImageTile;
      return { place, tile, failed: () => failed };
    });
    for (const { tile } of tiles) source.dispatchEvent(new TileSourceEvent("tileloadstart", tile));
    for (const { tile, place } of tiles) source.getTileLoadFunction()(tile, `https://open.test/#${place}`);
    await new Promise((done) => setTimeout(done, 20));
    for (const { tile, failed } of tiles)
      source.dispatchEvent(new TileSourceEvent(failed() ? "tileloaderror" : "tileloadend", tile));
  };
  const PARTS = "A: parts of it could not load (HTTP 500)";

  down.set("2/0/0", 500).set("2/1/0", 503);
  await draw("2/0/0", "2/1/0", "2/2/0");
  expect(said).toBe(PARTS);
  await draw("2/3/0"); // the map is dragged: the failed squares are still empty
  expect(said).toBe(PARTS);
  down.delete("2/0/0");
  await draw("2/0/0");
  expect(said).toBe("A: parts of it could not load (HTTP 503)");
  down.set("2/1/0", 404); // asked again, the service says that it has no such tile
  await draw("2/1/0", "2/2/0");
  expect(said).toBe("");

  down.set("2/0/0", 500);
  await draw("2/0/0");
  expect(said).toBe(PARTS);
  await draw("3/0/0"); // another zoom level
  expect(said).toBe("");

  await draw("2/0/0");
  handle.update(inst, dayWindow("2026-12-09"));
  await draw("2/2/0");
  expect(said).toBe("");
});
