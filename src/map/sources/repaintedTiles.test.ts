// @vitest-environment happy-dom
import type { ImageTile } from "ol";
import type { FrameState } from "ol/Map";
import type TileLayer from "ol/layer/Tile";
import { get as getProjection } from "ol/proj";
import RenderEvent from "ol/render/Event";
import { TileSourceEvent } from "ol/source/Tile";
import type XYZ from "ol/source/XYZ";
import TileState from "ol/TileState";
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

describe("a failed tile, which stays an empty square", () => {
  /** A layer on a map. `frame` draws the map at a level of its own; tiles, by z/x/y, are asked for and end. */
  function onMap(tiling?: RepaintedSpec["tiling"]) {
    /** What a tile is answered with: a status that is an error, or else its picture. */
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
      maxZoom: 7,
      ...(tiling ? { tiling } : {}),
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
    const layer = handle.layer as TileLayer<XYZ>;
    const source = layer.getSource()!;
    const onTheirWay = new Map<string, { tile: ImageTile; failed: boolean }>();
    const ask = (...places: string[]) => {
      for (const place of places) {
        const image = document.createElement("img");
        const asked = { failed: false } as { tile: ImageTile; failed: boolean };
        asked.tile = {
          getImage: () => image,
          getKey: () => place,
          getState: () => TileState.LOADED, // nothing to cancel
          getTileCoord: () => place.split("/").map(Number),
          addEventListener() {},
          removeEventListener() {},
          setState: () => void (asked.failed = true),
        } as unknown as ImageTile;
        onTheirWay.set(place, asked);
        source.dispatchEvent(new TileSourceEvent("tileloadstart", asked.tile));
        source.getTileLoadFunction()(asked.tile, `https://open.test/#${place}`);
      }
    };
    const end = async (...places: string[]) => {
      await new Promise((done) => setTimeout(done, 20));
      for (const place of places) {
        const { tile, failed } = onTheirWay.get(place)!;
        source.dispatchEvent(new TileSourceEvent(failed ? "tileloaderror" : "tileloadend", tile));
      }
    };
    return {
      handle,
      down,
      said: () => said,
      ask,
      end,
      /** The map asks for these tiles together, and they all end. */
      async draw(...places: string[]) {
        ask(...places);
        await end(...places);
      },
      async frame(level: number) {
        const frameState = {
          viewState: {
            resolution: 156543.03392804097 / 2 ** level,
            center: [0, 0],
            projection: getProjection("EPSG:3857")!,
          },
          viewHints: [0, 0],
          extent: [-1e6, -1e6, 1e6, 1e6],
          wantedTiles: {},
        } as unknown as FrameState;
        layer.dispatchEvent(new RenderEvent("postrender", undefined, frameState));
        await Promise.resolve();
      },
    };
  }
  const PARTS = "A: parts of it could not load (HTTP 500)";

  it("is said for as long as it is missing, whatever else comes", async () => {
    const { down, said, frame, draw } = onMap();
    down.set("2/0/0", 500).set("2/1/0", 503);
    await frame(2);
    await draw("2/0/0", "2/1/0", "2/2/0");
    expect(said()).toBe(PARTS);
    await draw("2/3/0"); // the map is dragged: the failed squares are still empty
    expect(said()).toBe(PARTS);
    down.delete("2/0/0");
    await draw("2/0/0");
    expect(said()).toBe("A: parts of it could not load (HTTP 503)");
    down.set("2/1/0", 404); // asked again, the service says that it has no such tile
    await draw("2/1/0", "2/2/0");
    expect(said()).toBe("");
  });

  it("is not said at another level, and is again back at its own, where nothing is asked", async () => {
    const { down, said, frame, draw } = onMap();
    down.set("4/9/8", 500);
    await frame(4);
    await draw("4/9/8", "4/8/8");
    await frame(6);
    expect(said(), "the map still has every tile there").toBe("");
    await frame(4);
    expect(said()).toBe(PARTS);
    await frame(6);
    await draw("6/36/32");
    expect(said()).toBe("");
    await frame(4);
    expect(said()).toBe(PARTS);
  });

  it("stays said when a drag takes a tile of another level, as a reprojected view has", async () => {
    const { down, said, frame, draw } = onMap({ projection: "EPSG:4326" });
    down.set("4/0/0", 500);
    await frame(3);
    await draw("4/0/0", "3/0/0");
    expect(said()).toBe(PARTS);
    await draw("2/1/0");
    expect(said()).toBe(PARTS);
  });

  it("is said in a view that takes tiles of several levels, also when they come one after another", async () => {
    const { down, said, frame, ask, end } = onMap({ projection: "EPSG:4326" });
    down.set("4/0/0", 500);
    await frame(3);
    ask("4/0/0", "3/0/0");
    await end("4/0/0"); // fails at once
    ask("2/0/0"); // the others are still on their way
    await end("3/0/0", "2/0/0");
    expect(said()).toBe(PARTS);
  });

  it("of a reprojected layer is said one level away too, where the map takes it from its cache", async () => {
    const { down, said, frame, draw } = onMap({ projection: "EPSG:4326" });
    down.set("3/2/8", 500);
    await frame(3);
    await draw("3/2/8", "3/2/7");
    await frame(4);
    expect(said()).toBe(PARTS);
    await frame(2);
    expect(said()).toBe(PARTS);
    await frame(5);
    expect(said()).toBe("");
  });

  it("of a layer in the map's projection is said at its own level only", async () => {
    const { down, said, frame, draw } = onMap();
    down.set("3/2/2", 500);
    await frame(3);
    await draw("3/2/2", "3/2/3");
    await frame(4);
    expect(said()).toBe("");
  });

  it("is forgotten with its date and its style", async () => {
    const { handle, down, said, frame, draw } = onMap();
    down.set("2/0/0", 500);
    await frame(2);
    const changes: [LayerInstance, string][] = [
      [inst, "2026-12-09"],
      [{ ...inst, range: [0, 2] }, "2026-12-09"],
    ];
    for (const [change, when] of changes) {
      await draw("2/0/0", "2/1/0");
      expect(said()).toBe(PARTS);
      handle.update(change, dayWindow(when));
      await draw("2/2/0");
      expect(said()).toBe("");
      await frame(3);
      await frame(2);
      expect(said()).toBe("");
    }
  });

  it("is no reason to say that there is no data beside tiles that came", async () => {
    const { down, said, frame, draw } = onMap();
    await frame(2);
    await draw("2/0/0");
    down.set("2/3/0", 404);
    await draw("2/3/0"); // a drag reaches an area that the service has no tiles for
    expect(said()).toBe("");
  });
});

it("asks anew after every change, also back to one it had, but for no picture that it kept", async () => {
  const fetched: string[] = [];
  const ctx = {
    app: { hosts: { "open.test": { cors: true } } },
    pools: new Map(),
    palettes: [],
    status: () => 0,
  } as unknown as LayerContext;
  const handle = repaintedLayer(cfg, inst, dayWindow("2026-12-10"), ctx, {
    maxZoom: 3,
    hostUrl: "https://open.test/",
    request: async (_tile, when) => {
      const url = `https://open.test/kept/${JSON.stringify(when)}`;
      return {
        url,
        decode: () => 0,
        load: async () => {
          fetched.push(url);
          return new Uint8ClampedArray(SIZE);
        },
      };
    },
  });
  const source = (handle.layer as TileLayer<XYZ>).getSource()!;
  const seen: { key: string; address: string | undefined }[] = [];
  for (const day of ["2026-12-10", "2026-12-09", "2026-12-10"]) {
    handle.update(inst, dayWindow(day));
    seen.push({
      key: source.getKey(),
      address: source.getTileUrlFunction()([1, 0, 0], 1, getProjection("EPSG:3857")!),
    });
    const tile = {
      getImage: () => document.createElement("img"),
      getTileCoord: () => [1, 0, 0],
      addEventListener() {},
      removeEventListener() {},
      setState: vi.fn(),
    };
    source.getTileLoadFunction()(tile as unknown as ImageTile, "https://open.test/#1/0/0");
    await new Promise((done) => setTimeout(done, 20));
  }
  // OpenLayers keeps tiles, failed ones too, by the key.
  expect(new Set(seen.map(({ key }) => key)).size).toBe(3);
  expect(new Set(seen.map(({ address }) => address))).toEqual(new Set(["https://open.test/#1/0/0"]));
  expect(fetched).toHaveLength(2);
});
