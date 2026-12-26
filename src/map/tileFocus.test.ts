import type TileLayerType from "ol/layer/Tile";
import TileLayer from "ol/layer/Tile";
import { get as getProjection } from "ol/proj";
import RenderEvent from "ol/render/Event";
import XYZ from "ol/source/XYZ";
import type Tile from "ol/Tile";
import TileQueue from "ol/TileQueue";
import TileState from "ol/TileState";
import { getUid } from "ol/util";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { AppConfig } from "../core/types";
import { focusTiles, wasCancelled } from "./tileFocus";

/** Just enough of an <img> for ol/ImageTile in Node. */
class FakeImage {
  src = "";
  addEventListener() {}
  removeEventListener() {}
}
beforeAll(() => vi.stubGlobal("Image", FakeImage));
afterAll(() => vi.unstubAllGlobals());

const flush = () => new Promise((r) => setTimeout(r, 0));

function setup(maxConnections?: number) {
  const source = new XYZ({ url: "https://slow.test/{z}/{x}/{y}.png", transition: 0 });
  const layer: TileLayerType = new TileLayer({ source });
  const hosts = { "slow.test": { cors: false, ...(maxConnections ? { maxConnections } : {}) } };
  const dispose = focusTiles(source, layer, {
    app: { hosts } as unknown as AppConfig,
    pools: new Map(),
  });
  const queue = new TileQueue(
    () => 0,
    () => {},
  );
  const load = (tiles: Tile[]) => {
    for (const t of tiles) if (!queue.isKeyQueued(t.getKey())) queue.enqueue([t, getUid(source), [0, 0], 1]);
    queue.loadMoreTiles(32, 32);
  };
  const tile = (x: number) => source.getTile(3, x, 3, 1, getProjection("EPSG:3857")!)!;
  /** Render a frame that wants exactly these tiles. */
  const frame = (wanted: Tile[]) =>
    layer.dispatchEvent(
      new RenderEvent("postrender", undefined, {
        viewState: { projection: getProjection("EPSG:3857"), resolution: 19567.88, center: [0, 0] },
        viewHints: [0, 0],
        extent: [-1, -1, 1, 1],
        wantedTiles: { [getUid(source)]: Object.fromEntries(wanted.map((t) => [t.getKey(), true])) },
      } as never),
    );
  const src = (t: Tile) => (t as unknown as { getImage(): FakeImage }).getImage().src;
  return { source, layer, queue, load, tile, frame, src, dispose };
}

describe("focusTiles", () => {
  it("cancels an unwanted load, frees its queue slot and leaves the tile loadable", async () => {
    const s = setup();
    const events: [string, boolean][] = [];
    s.source.on(
      ["tileloadstart", "tileloaderror"] as never,
      ((e: { type: string; tile: Tile }) => events.push([e.type, wasCancelled(e.tile)])) as never,
    );
    const a = s.tile(1);
    const b = s.tile(4);
    s.load([a, b]);
    expect(s.queue.getTilesLoading()).toBe(2);

    s.frame([b]);
    await flush();
    expect(s.queue.getTilesLoading()).toBe(1);
    expect(a.getState()).toBe(TileState.IDLE);
    expect(s.src(a)).toBe("");
    expect(s.src(b)).toContain("/3/4/3.png");
    expect(events).toContainEqual(["tileloaderror", true]);

    s.load([a]);
    expect(a.getState()).toBe(TileState.LOADING);
    expect(wasCancelled(a)).toBe(false);
    expect(s.src(a)).toContain("/3/1/3.png");
    expect(s.queue.getTilesLoading()).toBe(2);
    s.dispose();
    expect(s.queue.getTilesLoading()).toBe(0);
  });

  it("holds requests beyond the host's cap and never sends a cancelled one", async () => {
    const s = setup(1);
    const tiles = [s.tile(0), s.tile(4), s.tile(7)];
    s.frame(tiles);
    s.load(tiles);
    await flush();
    const sent = tiles.filter((t) => s.src(t));
    expect(sent).toEqual([tiles[1]]); // nearest the view centre
    s.frame([tiles[2]!]);
    await flush();
    expect(s.src(tiles[0]!)).toBe("");
    expect(s.src(tiles[2]!)).not.toBe("");
    expect(s.queue.getTilesLoading()).toBe(1);
    s.dispose();
  });

  it("stops an invisible (opacity 0) layer from requesting tiles", async () => {
    const s = setup();
    s.load([s.tile(1)]);
    s.layer.setOpacity(0);
    await flush();
    expect(s.layer.getMinZoom()).toBe(Infinity);
    expect(s.queue.getTilesLoading()).toBe(0);
    s.layer.setOpacity(1);
    expect(s.layer.getMinZoom()).toBe(-Infinity);
    s.dispose();
  });
});

describe("a map in degrees", () => {
  /** Whether loads of a source are cancelled when the view moves on. */
  const isCancelled = async (projection: "EPSG:3857" | "EPSG:4326") => {
    const source = new XYZ({ url: "https://slow.test/{z}/{x}/{y}.png", transition: 0, projection });
    const layer: TileLayerType = new TileLayer({ source });
    const app = { hosts: {}, map: { projection: "EPSG:4326" } } as unknown as AppConfig;
    const dispose = focusTiles(source, layer, { app, pools: new Map() });
    const tile = source.getTile(3, 1, 1, 1, getProjection(projection)!)!;
    tile.load();
    layer.dispatchEvent(
      new RenderEvent("postrender", undefined, {
        viewState: { projection: getProjection("EPSG:4326"), resolution: 0.17, center: [0, 0] },
        viewHints: [0, 0],
        extent: [-1, -1, 1, 1],
        wantedTiles: {},
      } as never),
    );
    await flush();
    const cancelled = wasCancelled(tile);
    dispose();
    return cancelled;
  };
  it("cancels tiles of its own projection, and leaves those that are redrawn", async () => {
    expect(await isCancelled("EPSG:4326")).toBe(true);
    expect(await isCancelled("EPSG:3857")).toBe(false);
  });
});
