import type TileLayer from "ol/layer/Tile";
import type XYZ from "ol/source/XYZ";
import { describe, expect, it, vi } from "vitest";
import app from "../../../public/config/app.json";
import imagery from "../../../public/config/layers/imagery.json";
import { addLayer } from "../../core/actions";
import type { AppConfig, AppState, LayerConfig, LayerInstance, When } from "../../core/types";
import { dayWindow, minuteWindow } from "../../time/window";
import type { LayerContext } from "../registry";
import { xyzTimeLayer } from "./xyzTime";
import { TILE_LAYERS } from "./fixtures/tileLayers";

const cfgs = [...(imagery.layers as unknown as LayerConfig[]), ...TILE_LAYERS];
const byId = (id: string) => cfgs.find((l) => l.id === id)!;
const ctx = (): LayerContext =>
  ({ app: app as unknown as AppConfig, status: vi.fn(), clearStatus: vi.fn(), snapshots: {} }) as never;
const mk = (id: string): LayerInstance => ({ uid: `u-${id}`, id, opacity: 1, visible: true });
const build = (id: string, when: When, c = ctx()) => {
  const h = xyzTimeLayer(byId(id), mk(id), when, c);
  const source = (h.layer as TileLayer<XYZ>).getSource()!;
  return { h, source, c };
};
/** URL the source would request for the tile at [z, x, y]. */
const urlAt = (source: XYZ, z: number, x: number, y: number) =>
  source.getTileUrlFunction()([z, x, y], 1, source.getProjection()!);

describe("xyz-time factory", () => {
  it("reads EPSG:4326 512 px tiles for the selected date, with CORS on a host that allows it", () => {
    const { source } = build("daily", dayWindow("2026-12-10"));
    expect(source.getProjection()?.getCode()).toBe("EPSG:4326");
    expect(source.getTileGrid()?.getTileSize(0)).toBe(512);
    expect(urlAt(source, 2, 3, 1)).toContain("/daily/2026/20261210/2/1_3.png");
    expect((source as unknown as { crossOrigin: unknown }).crossOrigin).toBe("anonymous");
  });

  it("never sets crossOrigin for a host that is not CORS-enabled", () => {
    const { source } = build("ten-minutes", minuteWindow("2026-12-14T20:00Z"));
    expect((source as unknown as { crossOrigin: unknown }).crossOrigin).toBeNull();
    expect(urlAt(source, 1, 1, 0)).toBe("https://closed.example/disk/20263482000/2/1/1.png");
  });

  it("re-requests when the date changes, and for a sub-daily layer when the time changes", () => {
    const { h, source } = build("daily", dayWindow("2026-12-10"));
    const before = urlAt(source, 1, 0, 0);
    h.update(mk("daily"), dayWindow("2026-12-09"));
    expect(urlAt(source, 1, 0, 0)).toContain("/20261209/");
    expect(urlAt(source, 1, 0, 0)).not.toBe(before);

    const g = build("ten-minutes", minuteWindow("2026-12-14T20:00Z"));
    g.h.update(mk("ten-minutes"), minuteWindow("2026-12-14T20:10Z"));
    expect(urlAt(g.source, 1, 0, 0)).toContain("/20263482010/");
  });

  it("does not rebuild the tile URL while the window stays the same", () => {
    const { h, source } = build("daily", dayWindow("2026-12-10"));
    const spy = vi.spyOn(source, "setTileUrlFunction");
    h.update({ ...mk("daily"), opacity: 0.5 }, dayWindow("2026-12-10"));
    expect(spy).not.toHaveBeenCalled();
    h.update(mk("daily"), dayWindow("2026-12-10", 2));
    expect(spy).toHaveBeenCalledOnce();
  });

  it("keeps 404 tiles silent: no error status, busy cleared", () => {
    const { source, c } = build("daily", dayWindow("2026-12-10"));
    source.dispatchEvent("tileloadstart");
    source.dispatchEvent("tileloadstart");
    source.dispatchEvent("tileloaderror");
    source.dispatchEvent("tileloaderror");
    expect(c.status).toHaveBeenCalledTimes(1);
    expect(c.status).toHaveBeenCalledWith(expect.objectContaining({ level: "busy" }));
    expect(c.status).not.toHaveBeenCalledWith(expect.objectContaining({ level: "error" }));
    expect(c.clearStatus).toHaveBeenCalledTimes(1);
  });
});

describe("imagery layers", () => {
  const lookup = (id: string) => cfgs.find((l) => l.id === id);
  const base = { layers: [], selected: null } as unknown as AppState;

  it("stacks: adding another layer keeps the first, the new one on top", () => {
    let s = addLayer(base, lookup, "daily");
    s = addLayer(s, lookup, "ten-minutes");
    s = addLayer(s, lookup, "undated");
    expect(s.layers.map((l) => l.id)).toEqual(["daily", "ten-minutes", "undated"]);
  });
});
