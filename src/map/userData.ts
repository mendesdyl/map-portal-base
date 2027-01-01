// Map side of "My data": the user's own layers (dropped files, pasted URLs, ArcGIS services, drawings).
// The data stays in the browser: files are read with FileReader-style APIs and kept in localStorage,
// never sent anywhere. The list of layers lives in services/userDataStore.ts (outside AppState, so it is
// not in the URL); this module draws them, loads them, hit-tests clicks and runs the drawing tools.
import Feature, { type FeatureLike } from "ol/Feature";
import Draw from "ol/interaction/Draw";
import GeoJSON from "ol/format/GeoJSON";
import { GeometryCollection, LineString, Point, type Geometry } from "ol/geom";
import ImageLayer from "ol/layer/Image";
import TileLayer from "ol/layer/Tile";
import VectorLayer from "ol/layer/Vector";
import ImageArcGISRest from "ol/source/ImageArcGISRest";
import TileArcGISRest from "ol/source/TileArcGISRest";
import VectorSource from "ol/source/Vector";
import { Circle as CircleStyle, Fill, Icon, Stroke, Style } from "ol/style";
import { toLonLat, transformExtent } from "ol/proj";
import { isCorsHost } from "../core/config";
import { wrapLon } from "../core/format";
import type { Config, LayerConfig, LayerInstance, LonLat, UserDataConfig } from "../core/types";
import {
  classifyInput,
  looksLikeUrl,
  parseGeoJsonText,
  titleFromName,
  UserDataError,
  type UserFeature,
  type UserFeatureCollection,
} from "../services/userData";
import { checkGeoJson } from "../services/errorReport";
import { classifyArcgisUrl, featureQueryUrl } from "../services/userDataArcgis";
import { csvToFeatures } from "../services/userDataCsv";
import { exportFileName, toGeoJson, toKml, type ExportLayer } from "../services/userDataExport";
import { iconDataUrl } from "../services/userDataIcon";
import { fetchWithin, isSilence, silenceLimit } from "../services/request";
import type { StatusMessage } from "../services/status";
import { createTurns, type Turns } from "../services/turns";
import { createUserData, type UserData, type UserLayer } from "../services/userDataStore";
import { createAreaLoads, type AreaLoads } from "./areaLoads";
import type { MapApi } from "./createMap";
import { fitToVisible } from "./fitView";
import { setDataAt } from "./layerData";
import { drawingActive } from "./pointQuery";
import { perMap } from "./perMap";
import { viewProjection } from "./projection";

/** For a layer or a drawing when the config names no colours. */
export const FALLBACK_COLOUR = "#1a73e8";

export interface MarkerChoice {
  icon: string;
  size: number;
  color: string;
}

export type Ingest = { ok: true; title: string; message: string } | { ok: false; error: string };

/** What a click on the map hit among the user's features. */
export interface UserHit {
  layerId: string;
  layerTitle: string;
  drawn: boolean;
  featureId: string | number | undefined;
  properties: Record<string, unknown>;
  lonLat: LonLat;
}

export interface UserDataTools {
  data: UserData;
  cfg: UserDataConfig;
  addFile(file: File): Promise<Ingest>;
  /** Add everything in a drop: files, or a dragged link. One result per item. */
  addDropped(dt: DataTransfer): Promise<Ingest[]>;
  /** Add what the user pasted: a URL (file or ArcGIS service). */
  addUrl(text: string): Promise<Ingest>;
  draw(kind: "point" | "line", marker: MarkerChoice, opts: { once: boolean }): void;
  cancelDraw(): void;
  isDrawing(): "point" | "line" | null;
  onDrawChange(fn: () => void): () => void;
  addPointAtCentre(marker: MarkerChoice): void;
  zoomTo(layerId: string): void;
  /**
   * The visible layers that read their features from a service, the top one first, for the point popup: it says when
   * one of them is still loading or has failed. (Layers from files and drawings always have their data.)
   */
  readFromServices(): { cfg: LayerConfig; inst: LayerInstance }[];
  /** Subscribe to clicks: the features under the click (empty = clicked elsewhere). */
  onClick(fn: (hits: UserHit[]) => void): () => void;
  /** Export every layer whose data is held here (files and drawings). Null when there is nothing to export. */
  exportText(format: "geojson" | "kml"): { text: string; name: string; mime: string } | null;
  /** Rows used in the export (for counts in the UI). */
  exportable(): ExportLayer[];
}

export interface UserDataDeps {
  config: Config;
  status: (m: StatusMessage) => void;
  clearStatus: (uid: string) => void;
  storage: Parameters<typeof createUserData>[0];
  /** Gets what goes wrong in something that follows the user's layers. */
  onError?: (e: unknown) => void;
  /** This portal's account of the servers that failed (see areaLoads.ts). */
  turns?: Turns;
}

/** Where `initUserData` keeps the tools on the map (see perMap.ts). */
const TOOLS = "userData";
const ROLE = "user-data";
const Z = 850;
const HIT_TOLERANCE = 8;
const GJ: Readonly<GeoJSON> = new GeoJSON();

/** The tools for this map, or undefined when `initUserData` has not run (the module is off). */
export function userDataTools(api: MapApi): UserDataTools | undefined {
  return api.map.get(TOOLS) as UserDataTools | undefined;
}

/** Why a cross-origin read failed, in words for the user. */
export function explainFetchError(e: unknown, url: string): string {
  let host = url;
  try {
    host = new URL(url).host;
  } catch {
    /* keep the raw text */
  }
  if (e instanceof TypeError)
    return `${host} does not let this site read it from the browser (no cross-origin permission). Download the file and drop it here instead.`;
  return e instanceof Error ? e.message : String(e);
}

export function initUserData(api: MapApi, deps: UserDataDeps): UserDataTools | undefined {
  const found = deps.config.userData;
  if (!found || deps.config.app.modules["userData"] === false) return undefined;
  return perMap(api.map, TOOLS, () => createTools(api, deps, found));
}

function createTools({ map, scope }: MapApi, deps: UserDataDeps, cfg: UserDataConfig): UserDataTools {
  const { app } = deps.config;
  const projection = viewProjection(app);
  const PROJ = { dataProjection: "EPSG:4326", featureProjection: projection } as const;
  const data = createUserData(deps.storage, cfg.limits.maxStoredBytes, deps.onError);

  // ---------- styles ----------
  const palette = cfg.colors.filter((c) => c.id !== "white").map((c) => c.value);
  const iconStyles = new Map<string, Style>();
  const iconStyle = (iconId: string, size: number, color: string): Style => {
    const key = `${iconId}|${size}|${color}`;
    let s = iconStyles.get(key);
    if (!s) {
      const def = cfg.icons.find((i) => i.id === iconId) ?? cfg.icons[0];
      s = new Style({
        image: new Icon({
          src: iconDataUrl(def?.path ?? "", color, size),
          anchor: def?.anchor ?? [0.5, 0.5],
        }),
      });
      iconStyles.set(key, s);
    }
    return s;
  };
  const styleFor = (base: string, drawn: boolean) => {
    const dot = new Style({
      image: new CircleStyle({
        radius: 6,
        fill: new Fill({ color: base }),
        stroke: new Stroke({ color: "#ffffff", width: 2 }),
      }),
    });
    const line = [
      new Style({ stroke: new Stroke({ color: "#ffffff", width: cfg.marker.lineWidth + 2 }) }),
      new Style({ stroke: new Stroke({ color: base, width: cfg.marker.lineWidth }) }),
    ];
    const area = new Style({
      stroke: new Stroke({ color: base, width: 2 }),
      fill: new Fill({ color: `${base}33` }),
    });
    return (f: FeatureLike): Style | Style[] => {
      const t = (f.getGeometry() as Geometry | undefined)?.getType();
      if (t === "Point" || t === "MultiPoint") {
        if (drawn && typeof f.get("icon") === "string")
          return iconStyle(
            f.get("icon") as string,
            Number(f.get("size")) || cfg.marker.defaultSize,
            (f.get("color") as string) || base,
          );
        return dot;
      }
      if (t === "LineString" || t === "MultiLineString") {
        if (drawn && typeof f.get("color") === "string") {
          const c = f.get("color") as string;
          return [
            line[0] as Style,
            new Style({ stroke: new Stroke({ color: c, width: cfg.marker.lineWidth }) }),
          ];
        }
        return line;
      }
      return area;
    };
  };

  // ---------- OL layers, kept in step with the store ----------
  interface Built {
    layer: TileLayer | ImageLayer<ImageArcGISRest> | VectorLayer<VectorSource>;
    data: UserFeatureCollection | undefined;
    source?: VectorSource;
    /** Of a layer that reads its features from a service. */
    loads?: AreaLoads;
  }
  const built = new Map<string, Built>();
  const colourIndex = new Map<string, number>();
  const baseColour = (id: string): string => {
    if (!colourIndex.has(id)) colourIndex.set(id, colourIndex.size);
    return palette[(colourIndex.get(id) as number) % palette.length] ?? FALLBACK_COLOUR;
  };
  const uidOf = (id: string) => `user-${id}`;
  const report = (id: string, level: StatusMessage["level"], text: string) =>
    deps.status({ level, text, uid: uidOf(id) });

  const crossOrigin = (url: string) => (isCorsHost(app, url) ? ("anonymous" as const) : undefined);

  /** Read a remote file; when the browser refuses (no CORS), say why. */
  async function fetchFile(url: string): Promise<Uint8Array> {
    const refused = (e: unknown) => {
      throw e instanceof TypeError ? new UserDataError(explainFetchError(e, url)) : e;
    };
    try {
      const { res, bytes } = await fetchWithin(silenceLimit(app), url, scope.signal).catch(refused);
      if (!res.ok) throw new UserDataError(`The server answered HTTP ${res.status} for ${url}.`);
      return await bytes();
    } catch (e) {
      if (!isSilence(e)) throw e;
      throw new UserDataError(`The server did not answer (${(e as Error).message}).`);
    }
  }

  // The portal goes: nothing is asked any more, and no next try waits.
  scope.signal.addEventListener("abort", () => built.forEach((b) => b.loads?.dispose()));

  function build(l: UserLayer): Built | null {
    const base = baseColour(l.id);
    if (l.kind === "geojson") {
      const source = new VectorSource({ features: GJ.readFeatures(l.data, PROJ) });
      l.data?.features.forEach((f, i) => {
        const feat = source.getFeatures()[i];
        if (f.id !== undefined && feat) feat.setId(f.id);
      });
      const layer = new VectorLayer({
        source,
        zIndex: Z,
        style: styleFor(base, Boolean(l.drawn)),
        properties: { role: ROLE, claimsClicks: true, userLayerId: l.id },
      });
      return { layer, data: l.data, source };
    }
    if (!l.url) return null;
    const url = l.url;
    if (l.kind === "arcgis-features") {
      const loads = createAreaLoads({
        title: l.title,
        uid: uidOf(l.id),
        address(extent, _resolution, projection) {
          const ll = transformExtent(extent, projection, "EPSG:4326").map((v, i) =>
            i % 2 === 0 ? Math.max(-180, Math.min(180, v)) : Math.max(-90, Math.min(90, v)),
          ) as [number, number, number, number];
          return featureQueryUrl({ serviceUrl: url, layerId: l.layerId ?? 0 }, ll, cfg.limits.maxFeatures);
        },
        read(answer, projection) {
          const doc = JSON.parse(answer) as {
            exceededTransferLimit?: boolean;
            properties?: { exceededTransferLimit?: boolean };
          };
          checkGeoJson(doc);
          const features = GJ.readFeatures(doc, { featureProjection: projection });
          return {
            features,
            part: Boolean(doc.exceededTransferLimit || doc.properties?.exceededTransferLimit),
          };
        },
        unreachable: explainFetchError,
        limitMs: silenceLimit(app),
        turns: deps.turns ?? createTurns(),
        status: deps.status,
        clearStatus: deps.clearStatus,
      });
      loads.show(l.visible);
      const { source } = loads;
      const layer = new VectorLayer({
        source,
        zIndex: Z,
        style: styleFor(base, false),
        properties: { role: ROLE, claimsClicks: true, userLayerId: l.id, uid: uidOf(l.id) },
      });
      setDataAt(layer, loads.dataAt);
      return { layer, data: undefined, source, loads };
    }
    const params = l.layerId !== undefined ? { LAYERS: `show:${l.layerId}` } : {};
    const co = crossOrigin(url);
    if (l.kind === "arcgis-tiles") {
      const source = new TileArcGISRest({ url, params, ...(co ? { crossOrigin: co } : {}) });
      source.on("tileloaderror", () => report(l.id, "error", `${l.title}: could not load the map tiles`));
      return { layer: new TileLayer({ source, zIndex: Z, properties: { role: ROLE } }), data: undefined };
    }
    const source = new ImageArcGISRest({ url, params, ratio: 1, ...(co ? { crossOrigin: co } : {}) });
    source.on("imageloaderror", () => report(l.id, "error", `${l.title}: could not load the image`));
    return { layer: new ImageLayer({ source, zIndex: Z, properties: { role: ROLE } }), data: undefined };
  }

  function sync(): void {
    const layers = data.store.get().layers;
    const ids = new Set(layers.map((l) => l.id));
    for (const [id, b] of built) {
      const l = layers.find((x) => x.id === id);
      if (!ids.has(id) || (l && l.kind === "geojson" && l.data !== b.data)) {
        map.removeLayer(b.layer);
        built.delete(id);
        b.loads?.dispose();
        deps.clearStatus(uidOf(id));
      }
    }
    for (const l of layers) {
      let b = built.get(l.id);
      if (!b) {
        b = build(l) ?? undefined;
        if (!b) continue;
        built.set(l.id, b);
        map.addLayer(b.layer);
      }
      b.layer.setVisible(l.visible);
      b.loads?.show(l.visible);
    }
  }
  data.store.subscribe(sync);
  sync();

  // ---------- reading input ----------
  const maxBytes = cfg.limits.maxFileBytes;
  const mb = (n: number) => `${Math.round(n / 1048576)} MB`;

  async function fromKml(bytes: Uint8Array): Promise<UserFeatureCollection> {
    const { kmlText, parseKml } = await import("./sources/vectorParse");
    const { features: feats, unread } = parseKml(kmlText(bytes), projection);
    if (unread) {
      if (!feats.some((f) => f.getGeometry())) throw new Error(`it ${unread}`);
      deps.status({ level: "info", standing: true, text: `My data: the file ${unread}`, uid: "user-unread" });
    }
    const flat: Feature[] = [];
    for (const f of feats) {
      const g = f.getGeometry();
      if (g instanceof GeometryCollection) {
        for (const part of g.getGeometries()) {
          const c = new Feature(part);
          const { geometry: _g, ...props } = f.getProperties();
          c.setProperties(props);
          flat.push(c);
        }
      } else flat.push(f);
    }
    const doc = GJ.writeFeaturesObject(flat, PROJ) as unknown as { features: UserFeature[] };
    for (const f of doc.features) {
      // Keep plain fields only: KML adds style objects and links that are not data.
      f.properties = Object.fromEntries(
        Object.entries(f.properties ?? {}).filter(([k, v]) => typeof v !== "object" && k !== "styleUrl"),
      );
    }
    return parseGeoJsonText(
      JSON.stringify({ type: "FeatureCollection", features: doc.features }),
      cfg.limits.maxFeatures,
    );
  }

  async function ingestBytes(
    name: string,
    bytes: Uint8Array,
  ): Promise<{ data: UserFeatureCollection; message: string }> {
    if (bytes.length > maxBytes)
      throw new UserDataError(`${name} is ${mb(bytes.length)}; the limit is ${mb(maxBytes)}.`);
    const kind = classifyInput(name, bytes);
    const text = () => new TextDecoder().decode(bytes);
    let fc: UserFeatureCollection;
    let skipped = 0;
    switch (kind) {
      case "csv": {
        const r = csvToFeatures(text(), { maxRows: cfg.limits.maxCsvRows });
        fc = r.collection;
        skipped = r.skipped;
        break;
      }
      case "geojson":
        fc = parseGeoJsonText(text(), cfg.limits.maxFeatures);
        break;
      case "kml":
      case "kmz":
        try {
          fc = await fromKml(bytes);
        } catch (e) {
          throw e instanceof UserDataError
            ? e
            : new UserDataError(
                `${name} could not be read as ${kind.toUpperCase()}: ${e instanceof Error ? e.message.replace(/\.$/, "") : "bad file"}.`,
              );
        }
        break;
      default:
        throw new UserDataError(
          `${name}: not a supported file. Use CSV (with lat and lon columns), GeoJSON, KML or KMZ.`,
        );
    }
    const n = fc.features.length;
    const message = `${n} feature${n === 1 ? "" : "s"}${skipped ? `, ${skipped} row${skipped === 1 ? "" : "s"} skipped (no usable coordinates)` : ""}`;
    return { data: fc, message };
  }

  const fail = (e: unknown): Ingest => ({
    ok: false,
    error: e instanceof Error ? e.message : "That could not be read.",
  });

  const tools: UserDataTools = {
    data,
    cfg,
    async addFile(file) {
      try {
        if (file.size > maxBytes)
          throw new UserDataError(`${file.name} is ${mb(file.size)}; the limit is ${mb(maxBytes)}.`);
        const bytes = new Uint8Array(await file.arrayBuffer());
        const r = await ingestBytes(file.name, bytes);
        const title = titleFromName(file.name);
        const layer = data.add({ title, kind: "geojson", data: r.data, note: r.message });
        tools.zoomTo(layer.id);
        return { ok: true, title, message: r.message };
      } catch (e) {
        return fail(e);
      }
    },
    async addUrl(text) {
      const url = text.trim();
      try {
        if (!looksLikeUrl(url))
          throw new UserDataError("Enter a full web address starting with http:// or https://.");
        const svc = classifyArcgisUrl(url);
        if (svc) {
          const kind =
            svc.kind === "feature-layer"
              ? "arcgis-features"
              : svc.kind === "map-server"
                ? "arcgis-tiles"
                : "arcgis-image";
          const note =
            svc.kind === "feature-layer"
              ? `ArcGIS features${svc.assumedLayer ? " (layer 0)" : ""}`
              : svc.kind === "map-server"
                ? "ArcGIS MapServer"
                : "ArcGIS ImageServer";
          data.add({
            title: svc.title,
            kind,
            url: svc.serviceUrl,
            ...(svc.layerId !== undefined ? { layerId: svc.layerId } : {}),
            note,
          });
          return { ok: true, title: svc.title, message: note };
        }
        const res = await fetchFile(url);
        const name = new URL(url).pathname.split("/").pop() || url;
        const r = await ingestBytes(name, res);
        const title = titleFromName(url);
        const layer = data.add({ title, kind: "geojson", data: r.data, note: r.message });
        tools.zoomTo(layer.id);
        return { ok: true, title, message: r.message };
      } catch (e) {
        return fail(e);
      }
    },
    zoomTo(id) {
      const b = built.get(id);
      const ext = b?.source?.getExtent();
      if (!ext || !ext.every(Number.isFinite)) return;
      fitToVisible(map, ext, { maxZoom: 10 });
    },
    exportable(): ExportLayer[] {
      return data.store
        .get()
        .layers.filter((l) => l.data && l.data.features.length > 0)
        .map((l) => ({ title: l.title, data: l.data as UserFeatureCollection }));
    },
    exportText(format) {
      const layers = tools.exportable();
      if (layers.length === 0) return null;
      const now = new Date();
      return format === "geojson"
        ? {
            text: toGeoJson(layers),
            name: exportFileName(app.shortTitle, "geojson", now),
            mime: "application/geo+json",
          }
        : {
            text: toKml(layers, app.shortTitle),
            name: exportFileName(app.shortTitle, "kml", now),
            mime: "application/vnd.google-earth.kml+xml",
          };
    },
    async addDropped(dt) {
      const files = [...dt.files];
      if (files.length) return Promise.all(files.map((f) => tools.addFile(f)));
      const text = (dt.getData("text/uri-list") || dt.getData("text/plain"))
        .split(/\r?\n/)
        .find((l) => l.trim() && !l.startsWith("#"));
      if (text) return [await tools.addUrl(text)];
      return [
        {
          ok: false,
          error: "Nothing readable was dropped. Drop a CSV, KML, KMZ or GeoJSON file, or a link.",
        },
      ];
    },
    readFromServices: () =>
      data.store
        .get()
        .layers.filter((l) => l.visible && l.kind === "arcgis-features")
        .reverse()
        .map(({ id, title }) => ({
          cfg: {
            id,
            title,
            group: "",
            kind: "overlay",
            status: "active",
            attribution: "",
            source: { type: ROLE },
          },
          inst: { uid: uidOf(id), id, opacity: 1, visible: true },
        })),
    // Drawing, clicks and the drawing-change signal are filled in below.
    draw() {},
    cancelDraw() {},
    isDrawing: () => null,
    onDrawChange: () => () => {},
    addPointAtCentre() {},
    onClick: () => () => {},
  };

  // ---------- drawing ----------
  const drawListeners = new Set<() => void>();
  let active: { kind: "point" | "line"; stop: () => void } | null = null;
  const nextName = (kind: "point" | "line") => {
    const label = kind === "point" ? "Point" : "Line";
    const used = (data.store.get().layers.find((l) => l.drawn)?.data?.features ?? [])
      .map((f) => String(f.properties?.["name"] ?? ""))
      .map((n) => (n.startsWith(`${label} `) ? Number(n.slice(label.length + 1)) : 0));
    return `${label} ${Math.max(0, ...used.filter(Number.isFinite)) + 1}`;
  };
  const lonLat = (c: number[]): [number, number] => {
    const [lon = 0, lat = 0] = toLonLat(c, projection);
    return [wrapLon(lon), lat];
  };
  const addPoint = (pos: [number, number], m: MarkerChoice) =>
    data.addDrawn({
      type: "Feature",
      geometry: { type: "Point", coordinates: pos },
      properties: { kind: "point", name: nextName("point"), icon: m.icon, size: m.size, color: m.color },
    });
  const notify = () => drawListeners.forEach((f) => f());

  tools.draw = (kind, marker, opts) => {
    tools.cancelDraw();
    const draw = new Draw({ type: kind === "point" ? "Point" : "LineString" });
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === "Escape" && scope.hears(ev)) {
        ev.stopPropagation();
        tools.cancelDraw();
      }
    };
    const stop = () => {
      map.removeInteraction(draw);
      document.removeEventListener("keydown", onKey, true);
      map.getTargetElement()?.style.removeProperty("cursor");
      active = null;
      notify();
    };
    draw.on("drawend", (e) => {
      const g = e.feature.getGeometry();
      if (g instanceof Point) addPoint(lonLat(g.getCoordinates()), marker);
      else if (g instanceof LineString)
        data.addDrawn({
          type: "Feature",
          geometry: { type: "LineString", coordinates: g.getCoordinates().map(lonLat) },
          properties: { kind: "line", name: nextName("line"), color: marker.color },
        });
      // OL finishes its own work for the shape first; a one-shot tool then removes itself.
      if (opts.once) setTimeout(stop, 0);
    });
    map.addInteraction(draw);
    document.addEventListener("keydown", onKey, { capture: true, signal: scope.signal });
    map.getTargetElement()?.style.setProperty("cursor", "crosshair");
    active = { kind, stop };
    notify();
  };
  tools.cancelDraw = () => active?.stop();
  tools.isDrawing = () => active?.kind ?? null;
  tools.onDrawChange = (fn) => {
    drawListeners.add(fn);
    return () => drawListeners.delete(fn);
  };
  tools.addPointAtCentre = (m) => {
    const c = map.getView().getCenter() ?? [0, 0];
    addPoint(lonLat(c), m);
  };

  // ---------- drop onto the map ----------
  // The whole map is a drop target. Results go to the status line so they show with the drawer closed.
  const mapEl = map.getTargetElement();
  const hasPayload = (dt: DataTransfer | null) =>
    Boolean(dt && (dt.files.length > 0 || [...dt.types].some((x) => x === "Files" || x === "text/uri-list")));
  mapEl?.addEventListener("dragover", (e) => {
    if (!hasPayload(e.dataTransfer)) return;
    e.preventDefault();
    mapEl.classList.add("mp-drop-over");
  });
  mapEl?.addEventListener("dragleave", () => mapEl.classList.remove("mp-drop-over"));
  mapEl?.addEventListener("drop", (e) => {
    mapEl.classList.remove("mp-drop-over");
    if (!e.dataTransfer || !hasPayload(e.dataTransfer)) return;
    e.preventDefault();
    void tools.addDropped(e.dataTransfer).then((rs) => {
      for (const r of rs)
        deps.status(
          r.ok
            ? { level: "info", text: `Added ${r.title} to My data (${r.message}).`, uid: "user-drop" }
            : { level: "error", text: r.error, uid: "user-drop" },
        );
    });
  });

  // ---------- clicks ----------
  const clickListeners = new Set<(h: UserHit[]) => void>();
  let drawingAtClick = false;
  map.on("click", () => {
    drawingAtClick = drawingActive(map);
  });
  map.on("singleclick", (e) => {
    if (drawingAtClick || drawingActive(map)) return;
    const hits: UserHit[] = [];
    map.forEachFeatureAtPixel(
      e.pixel,
      (f, layer) => {
        const id = layer?.get("userLayerId") as string | undefined;
        if (!id || hits.length >= 6) return;
        const l = data.store.get().layers.find((x) => x.id === id);
        const props = { ...(f.getProperties() as Record<string, unknown>) };
        delete props["geometry"];
        hits.push({
          layerId: id,
          layerTitle: l?.title ?? id,
          drawn: Boolean(l?.drawn),
          featureId: f.getId(),
          properties: props,
          lonLat: lonLat(e.coordinate),
        });
        return;
      },
      { hitTolerance: HIT_TOLERANCE, layerFilter: (l) => l.get("claimsClicks") === true },
    );
    clickListeners.forEach((fn) => fn(hits));
  });
  tools.onClick = (fn) => {
    clickListeners.add(fn);
    return () => clickListeners.delete(fn);
  };

  return tools;
}
