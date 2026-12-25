// Helpers for the download UI (menu, cart, extent setting) over the portal's cart and download settings, and
// the glue to the map.
import { isNarrow } from "../theme/size";
import type { Extent4326, LayerConfig, LayerInstance } from "../../core/types";
import type { CartItem } from "../../services/cart";
import { defaultLink, downloadLinks, type DataLink, type DataRequest } from "../../services/dataAccess";
import { resolveExtent } from "../../services/downloadSettings";
import { extentTools } from "../../map/extentTools";
import { perMap } from "../../map/perMap";
import type { AppContext } from "../context";

/** Draw the rectangle on the map while one is set. Safe to call from every component that needs it. */
export function bindExtentOverlay({ map, downloads }: AppContext): void {
  perMap(map.map, "extentOverlay", () => {
    const sync = () => extentTools(map).show(downloads.get().box);
    downloads.subscribe(sync);
    sync();
    return true;
  });
}

/** What the date bar selects for this layer instance (a study layer pinned to a date is one date). */
export function requestFor(ctx: AppContext, inst: LayerInstance): DataRequest {
  const s = ctx.store.get();
  return {
    date: inst.date ?? s.date,
    time: s.time,
    dateEnd: inst.date ? null : s.dateEnd,
  };
}

/** The extent the current setting selects (global, the visible map area, or the drawn box). */
export function currentExtent(ctx: AppContext): Extent4326 {
  return resolveExtent(ctx.downloads.get(), extentTools(ctx.map).viewExtent());
}

export function itemFor(cfg: LayerConfig, link: DataLink): CartItem {
  const detail = `${link.when}, ${link.label}`;
  return {
    url: link.url,
    filename: link.filename,
    label: `${cfg.title}, ${detail}`,
    title: cfg.title,
    detail,
    method: link.id,
  };
}

/** Add the layer's default download (whole file for global, a subset for view or box). Returns a message. */
export function addDefaultToCart(ctx: AppContext, inst: LayerInstance, cfg: LayerConfig): string {
  const req = requestFor(ctx, inst);
  const link = defaultLink(cfg, req, ctx.downloads.get().mode, currentExtent(ctx));
  if (!link) return `No download is available for ${cfg.title} on ${req.date}.`;
  return addToCart(ctx, cfg, link);
}

export function addToCart({ cart }: AppContext, cfg: LayerConfig, link: DataLink): string {
  const added = cart.add(itemFor(cfg, link));
  const n = cart.list().length;
  const what = `${cfg.title}, ${link.when}`;
  return added ? `Added to cart: ${what} (${n} item${n === 1 ? "" : "s"})` : `Already in the cart: ${what}`;
}

/**
 * Start a download with a hidden anchor (`download`, new tab). Data hosts are rarely CORS-enabled, so there
 * is no fetch; the browser navigates and the server's Content-Disposition does the rest.
 */
export function triggerDownload(url: string, filename: string): void {
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.target = "_blank";
  a.rel = "noopener";
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/** Links offered for a layer instance right now (for the menu). */
export function linksFor(ctx: AppContext, inst: LayerInstance, cfg: LayerConfig): DataLink[] {
  return downloadLinks(cfg, requestFor(ctx, inst), currentExtent(ctx));
}

/**
 * In a narrow portal the drawer covers the whole map, so drawing needs it closed. Returns a function that
 * reopens whichever panel was open. A no-op in a wider one.
 */
export function hideDrawerForDrawing(ctx: AppContext): () => void {
  if (!isNarrow(ctx.scope)) return () => {};
  return ctx.shell.setAside();
}
