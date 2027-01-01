// Basemap layer: one XYZ source swapped on basemap change; {date} URLs follow the end of the portal's window.
import TileLayer from "ol/layer/Tile";
import XYZ from "ol/source/XYZ";
import type { Store } from "../core/store";
import type { AppConfig, AppState, BasemapConfig } from "../core/types";
import { isCorsHost } from "../core/config";
import { endDay } from "../time/window";
import { tiledAt } from "./tiling";

export function basemapUrl(b: BasemapConfig, date: string, url = b.url): string {
  return url.replaceAll("{date}", date);
}

function source(app: AppConfig, b: BasemapConfig, date: string, url = b.url): XYZ {
  const u = basemapUrl(b, date, url);
  return new XYZ({
    ...tiledAt(u, b),
    attributions: b.attribution,
    maxZoom: b.maxZoom,
    crossOrigin: isCorsHost(app, u) ? "anonymous" : null,
  });
}

export interface BasemapLayers {
  basemap: TileLayer<XYZ>;
  labels: TileLayer<XYZ>;
  dispose(): void;
}

/** The two layers, kept in step with state.basemap and (for dated basemaps) the last day of state.when. */
export function createBasemapLayers(app: AppConfig, store: Store<AppState>): BasemapLayers {
  const base = new TileLayer<XYZ>({ zIndex: 0, properties: { role: "basemap" } });
  const labels = new TileLayer<XYZ>({ zIndex: 900, properties: { role: "labels" } });
  const find = (id: string) => app.basemaps.find((b) => b.id === id) ?? app.basemaps[0];

  const apply = (s: AppState) => {
    const b = find(s.basemap);
    if (!b) return;
    base.setSource(source(app, b, endDay(s.when)));
    if (b.labelsUrl) labels.setSource(source(app, b, endDay(s.when), b.labelsUrl));
    else labels.setSource(null);
  };
  apply(store.get());
  const dispose = store.subscribe((next, prev) => {
    const dated = find(next.basemap)?.url.includes("{date}");
    if (next.basemap !== prev.basemap || (dated && endDay(next.when) !== endDay(prev.when))) apply(next);
  });
  return { basemap: base, labels, dispose };
}
