// Makes the tiles in view load first (see src/map/CLAUDE.md, "Tile priority"). OpenLayers orders and
// drops *queued* tiles itself but never cancels requests already sent; on a slow HTTP/1.1 host those
// hold every connection after a zoom. focusTiles wraps a source's tileLoadFunction to cancel them,
// and to hold back requests beyond the host's `maxConnections` so the next one is chosen here (nearest
// the view centre) instead of by the browser's first-in first-out queue.
import type { EventsKey } from "ol/events";
import type BaseLayer from "ol/layer/Base";
import type Layer from "ol/layer/Layer";
import { unByKey } from "ol/Observable";
import { getWidth } from "ol/extent";
import { equivalent } from "ol/proj";
import type RenderEvent from "ol/render/Event";
import type TileImage from "ol/source/TileImage";
import type Tile from "ol/Tile";
import TileState from "ol/TileState";
import { getUid } from "ol/util";
import type { AppConfig } from "../core/types";
import { viewProjection } from "./projection";
import { distanceToCentre, isUseful, type Box, type FocusView } from "./tilePriority";

/** ol/ViewHint values (the module is not typed for import). */
export const ANIMATING = 0;
const INTERACTING = 1;

interface ImageTileInternals {
  state: number;
  image_: HTMLImageElement;
  crossOrigin_?: string | null;
  referrerPolicy_?: ReferrerPolicy;
  unlistenImage_(): void;
  getImage(): HTMLImageElement;
}

interface Entry {
  tile: Tile;
  z: number;
  extent: Box;
  focus: Focus;
  pool: Pool | null;
  start(): void;
  onChange(): void;
}

interface Focus {
  view: FocusView | null;
  entries: Set<Entry>;
}

export interface Pool {
  cap: number;
  running: Set<Entry>;
  waiting: Set<Entry>;
  pumping: boolean;
}

/** One portal's queues, by host. */
export type TilePools = Map<string, Pool>;

/** Set on a tile whose load was cancelled. */
const CANCELLED = Symbol("cancelled");
type Marked = Tile & { [CANCELLED]?: boolean };

/**
 * True for a tile whose load was cancelled because it left the view. Loading trackers get a
 * `tileloaderror` for it and must not count that as a failure.
 */
export function wasCancelled(tile: Tile | undefined): boolean {
  return (tile as Marked | undefined)?.[CANCELLED] === true;
}

/** The pool of a host with `maxConnections` in app.json, else null (no limit). */
function poolFor(pools: TilePools, app: AppConfig, url: string): Pool | null {
  let host: string;
  try {
    host = new URL(url).host;
  } catch {
    return null;
  }
  const cap = app.hosts[host]?.maxConnections;
  if (!cap) return null;
  let pool = pools.get(host);
  if (!pool) pools.set(host, (pool = { cap, running: new Set(), waiting: new Set(), pumping: false }));
  return pool;
}

/** Start waiting tiles, nearest the view centre first. Deferred so that a whole batch is compared. */
function pump(pool: Pool): void {
  if (pool.pumping) return;
  pool.pumping = true;
  queueMicrotask(() => {
    pool.pumping = false;
    const distance = ({ extent, focus: { view } }: Entry) =>
      view ? distanceToCentre(extent, view.center, view.world) : 0;
    while (pool.running.size < pool.cap && pool.waiting.size > 0) {
      let next: Entry | undefined;
      let best = Infinity;
      for (const e of pool.waiting) {
        const d = distance(e);
        if (d < best) [next, best] = [e, d];
      }
      if (!next) break;
      pool.waiting.delete(next);
      pool.running.add(next);
      next.start();
    }
  });
}

function forget(entry: Entry): void {
  entry.tile.removeEventListener("change", entry.onChange);
  entry.focus.entries.delete(entry);
  const { pool } = entry;
  if (!pool) return;
  pool.waiting.delete(entry);
  pool.running.delete(entry);
  pump(pool);
}

/**
 * Abort a tile and leave it loadable again. OL has no LOADING → IDLE transition, so: ERROR (which
 * frees the TileQueue slot and tells the source), then reset to IDLE with a fresh image, so the
 * renderer queues it again when it is wanted. It never stays a blank error tile.
 */
function cancel(entry: Entry): void {
  forget(entry);
  const { tile } = entry;
  if (tile.getState() !== TileState.LOADING) return;
  const t = tile as unknown as ImageTileInternals;
  (tile as Marked)[CANCELLED] = true;
  t.unlistenImage_();
  const image = t.getImage();
  if (image.src) image.src = ""; // aborts the request; also works without CORS
  tile.setState(TileState.ERROR);
  const fresh = new Image();
  if (t.crossOrigin_ != null) fresh.crossOrigin = t.crossOrigin_;
  if (t.referrerPolicy_ !== undefined) fresh.referrerPolicy = t.referrerPolicy_;
  t.image_ = fresh;
  t.state = TileState.IDLE;
}

export interface FocusOptions {
  /** Layer whose opacity and visibility decide whether this one is seen (default: the layer itself). */
  follow?: BaseLayer;
}

/**
 * Give a tile source viewport-first loading. Call once after creating the layer; call the returned
 * function when the layer is removed (after detaching load-event listeners).
 *
 * Sources that OpenLayers reprojects (not in the map's projection) only get the hidden-layer rule: a ReprojTile
 * completes with whatever its source tiles gave, so cancelling those would leave holes.
 */
export function focusTiles(
  source: TileImage,
  layer: Layer,
  ctx: { app: AppConfig; pools: TilePools },
  options: FocusOptions = {},
): () => void {
  const follow = options.follow ?? layer;
  const focus: Focus = { view: null, entries: new Set() };
  const projection = viewProjection(ctx.app);
  const own = source.getProjection();
  const direct = !own || equivalent(own, projection);
  const world = getWidth(projection.getExtent());
  const load = source.getTileLoadFunction();
  const cancelWhere = (test: (e: Entry) => boolean) => {
    for (const e of [...focus.entries]) if (test(e)) cancel(e);
  };
  const useful = (e: Entry) =>
    !focus.view || isUseful({ key: e.tile.getKey(), z: e.z, extent: e.extent }, focus.view);

  // OL still requests tiles for a layer at opacity 0; an unreachable minZoom stops that.
  const minZoom = layer.getMinZoom();
  const hidden = () => !follow.getVisible() || follow.getOpacity() === 0;
  const onSeen = () => {
    layer.setMinZoom(follow.getOpacity() === 0 ? Infinity : minZoom);
    if (hidden()) queueMicrotask(() => hidden() && cancelWhere(() => true));
  };
  const keys: EventsKey[] = [follow.on("change:opacity", onSeen), follow.on("change:visible", onSeen)].flat();
  onSeen();

  if (direct) {
    source.setTileLoadFunction((tile, src) => {
      (tile as Marked)[CANCELLED] = false;
      const coord = tile.getTileCoord();
      const grid = source.getTileGridForProjection(projection);
      const pool = poolFor(ctx.pools, ctx.app, src);
      const entry: Entry = {
        tile,
        z: coord[0] as number,
        extent: grid.getTileCoordExtent(coord) as Box,
        focus,
        pool,
        start: () => load(tile, src),
        onChange: () => {
          const s = tile.getState();
          if (s === TileState.LOADED || s === TileState.ERROR || s === TileState.EMPTY) forget(entry);
        },
      };
      focus.entries.add(entry);
      tile.addEventListener("change", entry.onChange);
      // Mid-animation OL also asks for tiles of the zoom levels it passes through: send nothing.
      // Deferred, because ImageTile attaches its image listeners after this function returns.
      if (focus.view?.target && !useful(entry)) queueMicrotask(() => cancel(entry));
      else if (pool) {
        pool.waiting.add(entry);
        pump(pool);
      } else entry.start();
    });

    keys.push(
      ...[
        layer.on("postrender", (event: RenderEvent) => {
          const frame = event.frameState;
          if (!frame) return;
          const { viewState, viewHints, nextExtent } = frame;
          const grid = source.getTileGridForProjection(viewState.projection);
          const extent = frame.extent as Box;
          const center = viewState.center as [number, number];
          const next = viewState.nextResolution;
          let target: FocusView["target"] = null;
          if ((viewHints[ANIMATING] ?? 0) > 0 && next !== undefined && Number.isFinite(next)) {
            // OL gives nextExtent only when the animation also moves the centre. Otherwise (zoom
            // buttons, wheel) take the current view, widened when zooming out.
            const k = Math.max(1, next / viewState.resolution);
            const [x, y] = center;
            target = {
              z: grid.getZForResolution(next, source.zDirection),
              extent: (nextExtent as Box | undefined) ?? [
                x + (extent[0] - x) * k,
                y + (extent[1] - y) * k,
                x + (extent[2] - x) * k,
                y + (extent[3] - y) * k,
              ],
            };
          }
          focus.view = {
            wanted: frame.wantedTiles[getUid(source)] ?? {},
            z: grid.getZForResolution(viewState.resolution, source.zDirection),
            extent,
            center,
            interacting: (viewHints[INTERACTING] ?? 0) > 0,
            target,
            world,
          };
          // After the frame is complete, before OL's queue loads more.
          queueMicrotask(() => cancelWhere((e) => !useful(e)));
        }),
      ].flat(),
    );
  }

  return () => {
    unByKey(keys);
    cancelWhere(() => true);
  };
}
