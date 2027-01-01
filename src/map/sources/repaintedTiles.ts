// What repainted sources share (gibs-wmts is the one built in): an XYZ layer on the service's own grid whose
// tileLoadFunction fetches the service's picture, keeps its raw pixels, and shows them repainted in the
// layer's own colours. A style change gives the source a new key: OpenLayers keeps showing the old tiles
// while the new ones are painted, from the kept pixels when the request is the same (no network).
import type { EventsKey } from "ol/events";
import type ImageTile from "ol/ImageTile";
import TileLayer from "ol/layer/Tile";
import { unByKey } from "ol/Observable";
import { equivalent } from "ol/proj";
import type RenderEvent from "ol/render/Event";
import XYZ from "ol/source/XYZ";
import type { TileSourceEvent } from "ol/source/Tile";
import type Tile from "ol/Tile";
import TileState from "ol/TileState";
import { isCorsHost } from "../../core/config";
import { activeCrop, effectiveStyle, type EffectiveStyle } from "../../core/layerStyle";
import { effectiveOutside } from "../../core/outsideRange";
import { timeTemplate } from "../../core/steps";
import type { LayerConfig, LayerInstance, Tiling, When } from "../../core/types";
import { NoKey } from "../../services/serviceKeys";
import { tileSizeOf, type TileCoord } from "../../services/tiling";
import { whenText } from "../../time/window";
import type { LayerContext, LayerHandle } from "../registry";
import { viewProjection } from "../projection";
import { colourer, repaint, type PaintStyle, type PixelDecoder } from "../repaint";
import { ANIMATING, focusTiles, wasCancelled } from "../tileFocus";
import { tilingOptions } from "../tiling";

/** One tile's picture as the service has it. `url` identifies it, without a key: equal URLs are fetched once. */
export interface TileRequest {
  url: string;
  decode: PixelDecoder;
  /**
   * Fetches and returns the raw pixels of the whole tile: `tiling.tileSize` wide and high, 256 unless given. When the
   * service answers that there is no such tile, throw an error with `status: 404`: then there is no data. Any other
   * error is a failure of the service, and the portal says so.
   */
  load(signal: AbortSignal): Promise<Uint8ClampedArray<ArrayBuffer>>;
}

export interface RepaintedSpec {
  maxZoom: number;
  /** How the service cuts its tiles. Left out: Web Mercator, 256 px. */
  tiling?: Tiling;
  /** Any URL on the host the tiles come from (CORS check and connection limit). */
  hostUrl: string;
  /**
   * Whatever must be known before a tile can be asked for (colour map, grid), then the tile's request. `tile.z` is
   * the level of the grid, counted from 0.
   */
  request(tile: TileCoord, when: When, style: EffectiveStyle, keyed: Keyed): Promise<TileRequest | null>;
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

/** What the raw tiles that are kept for repainting may take, the oldest go first: 192 tiles of 256 px. */
const RAW_LIMIT = 192 * 256 * 256 * 4;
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
  size: number,
  signal: AbortSignal,
): Promise<Uint8ClampedArray<ArrayBuffer>> {
  const address = keyed(req.url);
  const tiles = address === req.url ? raw : own;
  const hit = tiles.get(address);
  if (hit) tiles.delete(address);
  const data = hit ?? (await req.load(signal));
  if (data.length !== size * size * 4) throw new Error(`not a map tile of ${size} by ${size}`);
  tiles.set(address, data);
  let all = 0;
  for (const kept of tiles.values()) all += kept.length;
  for (const [key, { length }] of tiles) {
    if (all <= RAW_LIMIT) break;
    tiles.delete(key);
    all -= length;
  }
  return data;
}

function toImage(
  image: HTMLImageElement,
  data: Uint8ClampedArray<ArrayBuffer>,
  size: number,
  signal: AbortSignal,
): Promise<void> {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  canvas.getContext("2d")?.putImageData(new ImageData(data, size, size), 0, 0);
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
  when: When,
  ctx: LayerContext,
  spec: RepaintedSpec,
): LayerHandle {
  if (!timeTemplate(cfg.source)) throw new Error("source has no time template");
  const title = cfg.shortTitle ?? cfg.title;
  const cors = isCorsHost(ctx.app, spec.hostUrl);
  const tiling = spec.tiling ?? {};
  const size = tileSizeOf(tiling);

  let shown = when;
  let style = effectiveStyle(cfg, inst);
  let paint = paintStyle(cfg, inst, ctx);
  const keyOf = () => JSON.stringify([shown, paint]);
  let key = keyOf();
  /** Changes so far. It tells the source's keys apart, also those of a window and style that it had before. */
  let turn = 0;
  const urlFn = (tc: number[] | null) =>
    tc ? `${spec.hostUrl.split(/[?#{]/)[0]}#${tc.join("/")}` : undefined;

  /**
   * Tiles that the service should have and that failed, with the reason: they stay empty, and the map does not ask for
   * them again. By the map's level in view when they were asked for, then z/x/y.
   */
  const holes = new Map<string, string>();
  /** Where each tile asked for is, by its URL. */
  const places = new WeakMap<Tile, string>();
  /** True once a tile of this window and style has come. */
  let came = false;
  /** The level of the map's own grid in view. Reprojected tiles have levels of their own, several in one view. */
  let level = -1;
  /** Whether the last thing looked at was a hole in view, which is then what the status says. */
  let toldHole = false;
  const aborts = new Set<AbortController>();
  const keyed = keyedBy(ctx, cfg, inst.uid);
  const keyless = new WeakSet<Tile>();
  const own: RawTiles = new Map();
  /** Why each failed tile did; null where the service says that it does not have it. */
  const reasons = new WeakMap<Tile, string | null>();
  const load = async (tile: ImageTile, url: string) => {
    // From the URL, not tile.getTileCoord(): OpenLayers wraps the column there, so a view across the date
    // line asks for a column that exists.
    const [z, x, y] = url
      .slice(url.indexOf("#") + 1)
      .split("/")
      .map(Number) as [number, number, number];
    places.set(tile, `${level}|${z}/${x}/${y}`);
    const image = tile.getImage() as HTMLImageElement;
    const abort = new AbortController();
    aborts.add(abort);
    const onChange = () => {
      if (wasCancelled(tile)) abort.abort();
    };
    tile.addEventListener("change", onChange);
    // The style and window this tile was asked for; a later change asks for new tiles.
    const [w, st, p] = [shown, style, paint];
    try {
      if (!cors) throw new Error("host does not allow reading pixels");
      const req = await spec.request({ z, x, y }, w, st, keyed);
      let data: Uint8ClampedArray<ArrayBuffer>;
      if (req) {
        data = new Uint8ClampedArray(await rawPixels(req, keyed, own, size, abort.signal));
        repaint(data, req.decode, colourer(p));
      } else data = new Uint8ClampedArray(size * size * 4); // outside the dataset
      if (abort.signal.aborted) return;
      await toImage(image, data, size, abort.signal);
    } catch (e) {
      if (e instanceof NoKey) keyless.add(tile);
      else if (!abort.signal.aborted) {
        const absent = (e as { status?: unknown } | null)?.status === 404;
        reasons.set(tile, absent ? null : e instanceof Error ? e.message : String(e));
      }
      if (!abort.signal.aborted) tile.setState(TileState.ERROR);
    } finally {
      tile.removeEventListener("change", onChange);
      aborts.delete(abort);
    }
  };

  const source = new XYZ({
    ...tilingOptions(tiling),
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

  /**
   * How many levels from its own a failed tile still counts. OpenLayers takes one from its cache without asking, and
   * where tiles are reprojected that can be at the next level of the map too. The cost: one level away it may be said
   * when nothing is missing.
   */
  const ownProjection = source.getProjection();
  const reach = !ownProjection || equivalent(ownProjection, viewProjection(ctx.app)) ? 0 : 1;
  const pending = new Set<Tile>();
  let failed = 0;
  const onStart = ({ tile }: TileSourceEvent) => {
    if (pending.size === 0) ctx.status({ level: "busy", text: `Loading ${title}…`, uid: inst.uid });
    pending.add(tile);
    ctx.health?.(inst.uid, "request");
  };
  /** Says that a tile is missing at the level in view. False when none is. */
  const tellHole = () => {
    const why = [...holes].find(([place]) => Math.abs(parseInt(place, 10) - level) <= reach)?.[1];
    toldHole = why !== undefined;
    if (!toldHole) return false;
    const what = came ? "parts of it could not load" : "could not load";
    ctx.status({ level: "error", text: `${title}: ${what} (${why})`, uid: inst.uid });
    return true;
  };
  /** Follows the map's level. While it animates, that is the one it goes to, whose tiles are asked for. */
  const onDrawn = ({ frameState }: RenderEvent) => {
    if (!frameState) return;
    const { viewState, viewHints } = frameState;
    const next = viewState.nextResolution;
    const moving = (viewHints[ANIMATING] ?? 0) > 0 && next !== undefined && Number.isFinite(next);
    const now = source
      .getTileGridForProjection(viewState.projection)
      .getZForResolution(moving ? next : viewState.resolution, source.zDirection);
    if (now === level) return;
    level = now;
    // The map may have every tile here already, and then nothing else says how they are.
    queueMicrotask(() => {
      const told = toldHole;
      if (pending.size === 0 && !tellHole() && told) ctx.clearStatus?.(inst.uid);
    });
  };
  const onEnd =
    (ok: boolean) =>
    ({ tile }: TileSourceEvent) => {
      if (!pending.delete(tile)) return;
      if (!wasCancelled(tile) && !keyless.has(tile)) {
        const why = reasons.get(tile);
        if (ok) ctx.health?.(inst.uid, "ok");
        else ctx.health?.(inst.uid, why === null ? "missing" : "fail", why ?? undefined);
        if (!ok) failed++;
        came ||= ok;
        const place = places.get(tile) ?? "";
        if (!ok && typeof why === "string") holes.set(place, why);
        else holes.delete(place);
      }
      if (pending.size > 0) return;
      // Beside tiles that came, one that the service does not have is no reason to say that there is no data.
      const none = failed > 0 && !came;
      failed = 0;
      if (tellHole()) return;
      if (none) {
        ctx.status({
          level: "error",
          text: `${title}: No data for ${whenText(shown)}`,
          uid: inst.uid,
          noData: { layerId: cfg.id, when: shown },
        });
      } else ctx.clearStatus?.(inst.uid);
    };
  const events: EventsKey[] = [
    source.on("tileloadstart", onStart),
    source.on("tileloadend", onEnd(true)),
    source.on("tileloaderror", onEnd(false)),
    layer.on("postrender", onDrawn),
  ];
  const unfocus = focusTiles(source, layer, ctx);

  return {
    layer,
    update(next, nextWhen) {
      shown = nextWhen;
      style = effectiveStyle(cfg, next);
      paint = paintStyle(cfg, next, ctx);
      const k = keyOf();
      if (k === key) return;
      key = k;
      pending.clear();
      failed = 0;
      holes.clear();
      came = false;
      // A key that it never had: the renderer asks for new tiles and keeps drawing the old ones until they arrive.
      // With an earlier key it would take those from its cache, failed ones too, and ask for nothing.
      source.setTileUrlFunction(urlFn, `${key}#${++turn}`);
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
