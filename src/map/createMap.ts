// Creates the OpenLayers map, in the projection of app.json, and wires it to the store.
import OlMap from "ol/Map";
import View from "ol/View";
import LayerGroup from "ol/layer/Group";
import { defaults as defaultControls } from "ol/control";
import DragPan from "ol/interaction/DragPan";
import { defaults as defaultInteractions } from "ol/interaction/defaults";
import Kinetic from "ol/Kinetic";
import { fromLonLat, toLonLat } from "ol/proj";
import { runAll } from "../core/cleanup";
import type { Store } from "../core/store";
import type { AppState, Config } from "../core/types";
import { setView } from "../core/actions";
import { wrapLon } from "../core/format";
import { createBasemapLayers } from "./basemap";
import { syncLayers } from "./layerSync";
import type { Scope } from "../services/scope";
import { viewProjection } from "./projection";
import type { LayerContext } from "./registry";
import { FlatScaleLine } from "./scaleLine";

export interface MapApi {
  map: OlMap;
  /** Group holding all data layers, for modules that need to add their own. */
  dataGroup: LayerGroup;
  /** The portal the map belongs to, for tools that listen on the page (see services/scope.ts). */
  scope: Scope;
  /** Subscribe to cursor position (lon/lat); null when the cursor leaves the map (callers keep the last one). */
  onCursor(fn: (lonLat: [number, number] | null) => void): () => void;
  /** Stops every request and animation, and takes the map off the page. */
  destroy(): void;
}

/** A sign for a zoom button. As a letter it would be as thin or as low as the font of the system has it. */
function sign(d: string): HTMLElement {
  const NS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", "21");
  svg.setAttribute("height", "21");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(NS, "path");
  path.setAttribute("d", d);
  path.setAttribute("fill", "currentColor");
  svg.append(path);
  const label = document.createElement("span");
  label.append(svg);
  return label;
}

export function createMap(
  target: HTMLElement,
  config: Config,
  store: Store<AppState>,
  ctx: LayerContext,
  scope: Scope,
  /** The user wants no movement: the view goes where it is sent at once, and stops when a drag ends. */
  still: () => boolean = () => false,
): MapApi {
  const { app } = config;
  const s = store.get();
  const projection = viewProjection(app);
  const view = new View({
    projection,
    center: fromLonLat(s.view.center, projection),
    zoom: s.view.zoom,
    minZoom: app.view.minZoom,
    maxZoom: app.view.maxZoom,
    constrainResolution: false,
  });
  // Every animation of the view goes through this one method: ours, the zoom buttons', the wheel's and the keys'.
  const animate = view.animateInternal.bind(view);
  view.animateInternal = (...steps) =>
    animate(...steps.map((s) => (typeof s === "object" && still() ? { ...s, duration: 0 } : s)));
  const kinetic = new Kinetic(-0.005, 0.05, 100); // OpenLayers' own values
  const glides = kinetic.end.bind(kinetic);
  kinetic.end = () => !still() && glides();
  const interactions = defaultInteractions({ onFocusOnly: false, dragPan: false });
  interactions.insertAt(0, new DragPan({ kinetic }));
  const dataGroup = new LayerGroup({ zIndex: 100, properties: { role: "data" } });
  const { basemap, labels, dispose: unsubBasemap } = createBasemapLayers(app, store);
  const map = new OlMap({
    target,
    view,
    layers: [basemap, dataGroup, labels],
    // Credits are shown by <mp-attribution> ("Source: …"), not by OL's Attribution control.
    controls: defaultControls({
      attribution: false,
      rotate: false,
      zoomOptions: {
        zoomInLabel: sign("M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z"),
        zoomOutLabel: sign("M5 11h14v2H5z"),
      },
    }).extend([
      new FlatScaleLine({ units: "metric", className: "mp-scale-metric" }),
      new FlatScaleLine({ units: "imperial", className: "mp-scale-imperial" }),
    ]),
    // OL's Map defaults to onFocusOnly interactions, which (because the map has a tabindex for keyboard
    // users) makes the first mouse drag do nothing. Pointer gestures always work; keyboard pan/zoom
    // still only react when the map is focused, since key events target the map element.
    interactions,
    // Above OL's 16: tiles held for a capped host (tileFocus) occupy slots without using a
    // connection, and must not starve the basemap and other fast hosts.
    maxTilesLoading: 32,
  });

  // View ⇄ store. A flag stops the store echo from animating the view back.
  let fromMap = false;
  map.on("moveend", () => {
    const c = view.getCenter();
    const z = view.getZoom();
    if (!c || z === undefined) return;
    const [lon, lat] = toLonLat(c, projection) as [number, number];
    fromMap = true;
    store.update((st) => setView(st, { center: [round(wrapLon(lon), 5), round(lat, 5)], zoom: round(z, 2) }));
    fromMap = false;
  });
  const unsubView = store.subscribe((next, prev) => {
    if (fromMap || next.view === prev.view) return;
    view.animate({ center: fromLonLat(next.view.center, projection), zoom: next.view.zoom, duration: 250 });
  });

  const unsubLayers = syncLayers(dataGroup, store, config, ctx);

  const cursorFns = new Set<(p: [number, number] | null) => void>();
  map.on("pointermove", (e) => {
    if (e.dragging) return;
    const ll = toLonLat(e.coordinate, projection) as [number, number];
    for (const fn of cursorFns) fn(ll);
  });
  target.addEventListener("pointerleave", () => cursorFns.forEach((fn) => fn(null)));

  return {
    map,
    dataGroup,
    scope,
    onCursor(fn) {
      cursorFns.add(fn);
      return () => cursorFns.delete(fn);
    },
    destroy() {
      runAll([
        unsubView,
        unsubLayers,
        unsubBasemap,
        () => cursorFns.clear(),
        () => view.cancelAnimations(),
        () => map.setTarget(undefined), // before dispose(): this takes OL's own listeners off the page
        () => map.dispose(),
      ]);
    },
  };
}

function round(n: number, d: number): number {
  const f = 10 ** d;
  return Math.round(n * f) / f;
}
