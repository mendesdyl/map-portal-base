// What a layer that draws features knows about its own data: it is there, it is on its way, or why it is not there.
// A click has to ask (LayerHandle.dataAt), because a map with nothing drawn on it does not mean that nothing is here.
import type { Coordinate } from "ol/coordinate";
import { containsCoordinate, containsExtent, type Extent } from "ol/extent";
import type BaseLayer from "ol/layer/Base";
import { failed, type Failed } from "../core/answer";
import type { Unknown } from "./identify";

/** Why the data for a place is not there, or that nobody knows what there is. */
export type NoData = Failed | Unknown;
/** Gives nothing when the data for a place is there, why it is not, or a promise while it loads (LayerHandle.dataAt). */
export type DataAt = (place: Coordinate) => NoData | undefined | Promise<NoData | undefined> | Promise<void>;

/** Says how one load ended. */
export interface Load {
  done(): void;
  /** It failed, or brought only a part. `why` follows the layer's name in the popup. */
  failed(why: string): void;
  /** It came, and does not say what there is: a file that only links to other files. The popup leaves the layer out. */
  unknown(): void;
}

export interface LayerData {
  /** A load starts: of `area` in the map's projection, or of everything, which takes the place of what was there. */
  load(area?: Extent): Load;
  /** A place that nobody asked for yet is still loading. */
  dataAt(place: Coordinate): NoData | undefined | Promise<NoData | undefined>;
  /** The layer goes: tells those who still wait. */
  dispose(): void;
}

interface Part {
  /** Null for everything. */
  area: Extent | null;
  /** Null while it loads. */
  end: "there" | NoData | null;
}

/** Why a layer that was removed, or that could not be drawn at all, has no answer. */
export const NOT_ON_THE_MAP = "it is not on the map";

export function createLayerData(): LayerData {
  let parts: Part[] = [];
  const waiting: (() => void)[] = [];
  const changed = () => waiting.splice(0).forEach((lookAgain) => lookAgain());
  const dataAt: LayerData["dataAt"] = (place) => {
    const ends = parts.filter(({ area }) => !area || containsCoordinate(area, place)).map(({ end }) => end);
    if (ends.includes("there")) return undefined;
    const last = ends.at(-1);
    // One that failed can be asked for again, so what is on its way counts first.
    if (last && last !== "there" && !ends.includes(null)) return last;
    return new Promise<void>((resolve) => waiting.push(resolve)).then(() => dataAt(place));
  };
  return {
    dataAt,
    load(area) {
      const part: Part = { area: area ?? null, end: null };
      // What failed there is being tried again. A map that keeps trying must not make the list longer each time.
      const old = ({ area: a, end }: Part) => end && end !== "there" && a && area && containsExtent(area, a);
      parts = area ? [...parts.filter((p) => !old(p)), part] : [part];
      const finish = (end: "there" | NoData) => {
        part.end = end;
        changed();
      };
      return {
        done: () => finish("there"),
        failed: (why) => finish(failed(why)),
        unknown: () => finish({ kind: "unknown" }),
      };
    },
    dispose() {
      parts = [{ area: null, end: failed(NOT_ON_THE_MAP) }];
      changed();
    },
  };
}

/** Where the answer to `dataAt` hangs on the OpenLayers layer, beside the `uid`. */
const PROPERTY = "dataAt";
export function setDataAt(layer: BaseLayer, dataAt: DataAt | undefined): void {
  layer.set(PROPERTY, dataAt, true);
}
export const dataAtOf = (layer: BaseLayer) => layer.get(PROPERTY) as DataAt | undefined;
