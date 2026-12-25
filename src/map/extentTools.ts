// Map side of the download extent: the current view as lon/lat, a "draw a rectangle" interaction
// (the original's RECTANGLE tool) and the box overlay shown while a rectangle is set.
import Draw, { createBox } from "ol/interaction/Draw";
import Feature from "ol/Feature";
import { fromExtent } from "ol/geom/Polygon";
import VectorLayer from "ol/layer/Vector";
import VectorSource from "ol/source/Vector";
import { Fill, Stroke, Style } from "ol/style";
import { transformExtent } from "ol/proj";
import type { Extent4326 } from "../core/types";
import { normalizeExtent } from "../services/dataAccess";
import type { MapApi } from "./createMap";
import { perMap } from "./perMap";

export interface ExtentTools {
  /** Visible map area in lon/lat (wrapped into ±180, clamped to ±90). */
  viewExtent(): Extent4326;
  /** Start drawing a rectangle; `onDone` gets it when the pointer is released. Esc cancels. */
  draw(onDone: (box: Extent4326) => void, onCancel?: () => void): void;
  cancelDraw(): void;
  isDrawing(): boolean;
  /** Show the rectangle on the map, or remove it (null). */
  show(box: Extent4326 | null): void;
}

/** Move a lon/lat extent by whole worlds so its centre is in [-180, 180]. */
export function wrapExtent(e: Extent4326): Extent4326 {
  const shift = Math.round((e[0] + e[2]) / 2 / 360) * 360;
  return normalizeExtent([e[0] - shift, e[1], e[2] - shift, e[3]]);
}

export const extentTools = (api: MapApi): ExtentTools =>
  perMap(api.map, "extentTools", () => createExtentTools(api));

function createExtentTools({ map, scope }: MapApi): ExtentTools {
  const source = new VectorSource();
  const layer = new VectorLayer({
    source,
    zIndex: 900,
    properties: { role: "download-extent" },
    style: new Style({
      stroke: new Stroke({ color: "#ffd34d", width: 2, lineDash: [8, 6] }),
      fill: new Fill({ color: "rgba(255, 211, 77, 0.12)" }),
    }),
  });
  map.addLayer(layer);
  let active: { draw: Draw; stop: () => void } | null = null;

  const tools: ExtentTools = {
    viewExtent() {
      const size = map.getSize();
      const e = map.getView().calculateExtent(size);
      const ll = transformExtent(e, map.getView().getProjection(), "EPSG:4326") as Extent4326;
      // Zoomed out past one world: the whole world.
      if (ll[2] - ll[0] >= 360) return normalizeExtent([-180, ll[1], 180, ll[3]]);
      return wrapExtent(ll);
    },
    draw(onDone, onCancel) {
      tools.cancelDraw();
      const draw = new Draw({ type: "Circle", geometryFunction: createBox(), freehand: true });
      const onKey = (ev: KeyboardEvent) => {
        if (ev.key === "Escape" && scope.hears(ev)) {
          tools.cancelDraw();
          onCancel?.();
        }
      };
      const stop = () => {
        map.removeInteraction(draw);
        document.removeEventListener("keydown", onKey, true);
        map.getTargetElement()?.style.removeProperty("cursor");
        active = null;
      };
      draw.on("drawend", (e) => {
        const g = e.feature.getGeometry();
        const ext = g?.getExtent();
        // Remove after the event so OL finishes its own cleanup first.
        setTimeout(stop, 0);
        if (!ext) return;
        const ll = transformExtent(ext, map.getView().getProjection(), "EPSG:4326") as Extent4326;
        onDone(wrapExtent(ll));
      });
      map.addInteraction(draw);
      document.addEventListener("keydown", onKey, { capture: true, signal: scope.signal });
      map.getTargetElement()?.style.setProperty("cursor", "crosshair");
      active = { draw, stop };
    },
    cancelDraw() {
      active?.stop();
    },
    isDrawing: () => active !== null,
    show(box) {
      source.clear();
      if (!box) return;
      const ext = transformExtent(box, "EPSG:4326", map.getView().getProjection());
      source.addFeature(new Feature(fromExtent(ext)));
    },
  };
  return tools;
}
