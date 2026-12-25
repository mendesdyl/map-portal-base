// What repainted sources share (gibs-wmts is the one built in): an XYZ layer in EPSG:3857 whose
// tileLoadFunction fetches the service's picture, keeps its raw pixels, and shows them repainted in the
// layer's own colours. A style change gives the source a new key: OpenLayers keeps showing the old tiles
// while the new ones are painted, from the kept pixels when the request is the same (no network).
import type { EventsKey } from "ol/events";
import type ImageTile from "ol/ImageTile";
import TileLayer from "ol/layer/Tile";
import { unByKey } from "ol/Observable";
import XYZ from "ol/source/XYZ";
import type { TileSourceEvent } from "ol/source/Tile";
import type Tile from "ol/Tile";
import TileState from "ol/TileState";
import { isCorsHost } from "../../core/config";
import { activeCrop, effectiveStyle, type EffectiveStyle } from "../../core/layerStyle";
import { effectiveOutside } from "../../core/outsideRange";
import type { AppState, LayerConfig, LayerInstance } from "../../core/types";
import { NoKey } from "../../services/serviceKeys";
import { serviceSlot, type ServiceSlot, type TileCoord } from "../../services/serviceRequests";
import type { LayerContext, LayerHandle } from "../registry";
import { colourer, repaint, type PaintStyle, type PixelDecoder } from "../repaint";
import { focusTiles, wasCancelled } from "../tileFocus";

/** One tile's picture as the service has it. `url` identifies it, without a key: equal URLs are fetched once. */
export interface TileRequest {
  url: string;
  decode: PixelDecoder;
  /** Fetches and returns the raw pixels of a 256 px Web Mercator tile. */
  load(signal: AbortSignal): Promise<Uint8ClampedArray<ArrayBuffer>>;
}

export interface RepaintedSpec {
  maxZoom: number;
  /** Any URL on the host the tiles come from (CORS check and connection limit). */
  hostUrl: string;
  /** Whatever must be known before a tile can be asked for (colour map, grid), then the tile's request. */
  request(
    tile: TileCoord,
    slot: ServiceSlot,
    style: EffectiveStyle,
    keyed: Keyed,
  ): Promise<TileRequest | null>;
}

/** A request URL with the user's key added; throws NoKey when the service needs one that is missing. */
export type Keyed = (url: string) => string;

export function keyedBy(ctx: LayerContext, cfg: LayerConfig, uid: string): Keyed {
  return (url) => {
    if (!ctx.withKey) return url;
    const out = ctx.withKey(cfg, url, uid);
    if (out === undefined) throw new NoKey(); // the key gate has told the user; the tile just stays empty
    return out;
  };
}

const SIZE = 256;
/** Raw tiles kept for repainting (256 KB each), oldest first. */
const RAW_LIMIT = 192;
type RawTiles = Map<string, Uint8ClampedArray<ArrayBuffer>>;
/**
 * Pure cache by address, shared by the page: the picture a service sent, before any layer's colours. Only what
 * anybody gets: a picture that was asked for with a key stays with the layer that asked.
 */
const raw: RawTiles = new Map();

async function rawPixels(
  req: TileRequest,
  keyed: Keyed,
  own: RawTiles,
  signal: AbortSignal,
): Promise<Uint8ClampedArray<ArrayBuffer>> {
  const address = keyed(req.url);
  const tiles = address === req.url ? raw : own;
  const hit = tiles.get(address);
  if (hit) tiles.delete(address);
  const data = hit ?? (await req.load(signal));
  tiles.set(address, data);
  for (const key of tiles.keys()) {
    if (tiles.size <= RAW_LIMIT) break;
    tiles.delete(key);
  }
  return data;
}

function toImage(
  image: HTMLImageElement,
  data: Uint8ClampedArray<ArrayBuffer>,
  signal: AbortSignal,
): Promise<void> {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = SIZE;
  canvas.getContext("2d")?.putImageData(new ImageData(data, SIZE, SIZE), 0, 0);
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob || signal.aborted) return reject(new Error("aborted"));
      const url = URL.createObjectURL(blob);
      const done = () => URL.revokeObjectURL(url);
      image.addEventListener("load", done, { once: true });
      image.addEventListener("error", done, { once: true });
      image.src = url;
      resolve();
    });
  });
}

export function paintStyle(
  cfg: LayerConfig,
  inst: LayerInstance,
  ctx: Pick<LayerContext, "palettes">,
): PaintStyle {
  const style = effectiveStyle(cfg, inst);
  const all = ctx.palettes ?? [];
  const p = all.find((x) => x.id === style.palette) ?? all[0];
  return {
    stops: p?.stops && p.stops.length >= 2 ? p.stops : (p?.swatch ?? ["#000000", "#ffffff"]),
    range: style.range,
    scale: style.scale,
    crop: activeCrop(cfg, inst, true),
    outside: effectiveOutside(cfg, inst),
    ...(cfg.style?.bands ? { bands: cfg.style.bands } : {}),
  };
}

export function repaintedLayer(
  cfg: LayerConfig,
  inst: LayerInstance,
  state: AppState,
  ctx: LayerContext,
  spec: RepaintedSpec,
): LayerHandle {
  const source0 = cfg.source;
  if (!("time" in source0) || !source0.time) throw new Error("source has no time template");
  const time = source0.time;
  const title = cfg.shortTitle ?? cfg.title;
  const cors = isCorsHost(ctx.app, spec.hostUrl);

  let slot = serviceSlot(time, inst, state);
  let style = effectiveStyle(cfg, inst);
  let paint = paintStyle(cfg, inst, ctx);
  const keyOf = () => JSON.stringify([slot, paint]);
  let key = keyOf();
  const urlFn = (tc: number[] | null) =>
    tc ? `${spec.hostUrl.split(/[?#{]/)[0]}#${tc.join("/")}` : undefined;

  const aborts = new Set<AbortController>();
  const keyed = keyedBy(ctx, cfg, inst.uid);
  const keyless = new WeakSet<Tile>();
  const own: RawTiles = new Map();
  const load = async (tile: ImageTile, url: string) => {
    // From the URL, not tile.getTileCoord(): OpenLayers wraps the column there, so a view across the date
    // line asks for a column that exists.
    const [z, x, y] = url
      .slice(url.indexOf("#") + 1)
      .split("/")
      .map(Number) as [number, number, number];
    const image = tile.getImage() as HTMLImageElement;
    const abort = new AbortController();
    aborts.add(abort);
    const onChange = () => {
      if (wasCancelled(tile)) abort.abort();
    };
    tile.addEventListener("change", onChange);
    // The style and date this tile was asked for; a later change asks for new tiles.
    const [s, st, p] = [slot, style, paint];
    try {
      if (!cors) throw new Error("host does not allow reading pixels");
      const req = await spec.request({ z, x, y }, s, st, keyed);
      let data: Uint8ClampedArray<ArrayBuffer>;
      if (req) {
        data = new Uint8ClampedArray(await rawPixels(req, keyed, own, abort.signal));
        repaint(data, req.decode, colourer(p));
      } else data = new Uint8ClampedArray(SIZE * SIZE * 4); // outside the dataset
      if (abort.signal.aborted) return;
      await toImage(image, data, abort.signal);
    } catch (e) {
      if (e instanceof NoKey) keyless.add(tile);
      if (!abort.signal.aborted) tile.setState(TileState.ERROR);
    } finally {
      tile.removeEventListener("change", onChange);
      aborts.delete(abort);
    }
  };

  const source = new XYZ({
    tileUrlFunction: urlFn,
    tileLoadFunction: (tile, url) => void load(tile as ImageTile, url),
    maxZoom: spec.maxZoom,
    attributions: cfg.attribution,
    interpolate: false,
    transition: 0,
  });
  source.setTileUrlFunction(urlFn, key);
  const layer = new TileLayer({
    source,
    ...(cfg.minZoom != null ? { minZoom: cfg.minZoom } : {}),
    ...(cfg.maxZoom != null ? { maxZoom: cfg.maxZoom } : {}),
  });

  const pending = new Set<Tile>();
  let loaded = 0;
  let failed = 0;
  const onStart = ({ tile }: TileSourceEvent) => {
    if (pending.size === 0) ctx.status({ level: "busy", text: `Loading ${title}…`, uid: inst.uid });
    pending.add(tile);
    ctx.health?.(inst.uid, "request");
  };
  const onEnd =
    (ok: boolean) =>
    ({ tile }: TileSourceEvent) => {
      if (!pending.delete(tile)) return;
      if (!wasCancelled(tile) && !keyless.has(tile)) {
        ctx.health?.(inst.uid, ok ? "ok" : "fail");
        if (ok) loaded++;
        else failed++;
      }
      if (pending.size > 0) return;
      if (failed > 0 && loaded === 0) {
        ctx.status({
          level: "error",
          text: `${title}: No data for ${slot.date}`,
          uid: inst.uid,
          noData: { layerId: cfg.id, date: slot.date },
        });
      } else ctx.clearStatus?.(inst.uid);
      loaded = failed = 0;
    };
  const events: EventsKey[] = [
    source.on("tileloadstart", onStart),
    source.on("tileloadend", onEnd(true)),
    source.on("tileloaderror", onEnd(false)),
  ];
  const unfocus = focusTiles(source, layer, ctx);

  return {
    layer,
    update(next, st) {
      slot = serviceSlot(time, next, st);
      style = effectiveStyle(cfg, next);
      paint = paintStyle(cfg, next, ctx);
      const k = keyOf();
      if (k === key) return;
      key = k;
      pending.clear();
      loaded = failed = 0;
      // A new key: the renderer asks for new tiles and keeps drawing the old ones until they arrive.
      source.setTileUrlFunction(urlFn, key);
    },
    dispose() {
      unByKey(events);
      unfocus();
      for (const a of aborts) a.abort();
      ctx.clearStatus?.(inst.uid);
      source.dispose();
    },
  };
}
