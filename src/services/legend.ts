// What the legend shows for a layer whose colours we do not paint ourselves. The config's legend image is the
// default; a source type may register a builder that asks for another image (e.g. one that follows the
// palette), or adds a line of text or colour classes.
import type { AppConfig, AppState, LayerConfig, LayerInstance, PointClasses } from "../core/types";

export interface LegendRequest {
  /** The layer as it is drawn now: a replacement service has its own source. */
  cfg: LayerConfig;
  inst: LayerInstance;
  state: AppState;
  app: AppConfig;
}

export interface Legend {
  /** Address of a picture of the colour scale; null for none. */
  image?: string | null;
  /** A line under that picture, e.g. the name of the file on show. */
  caption?: string | null;
  /** One row per colour class. */
  classes?: PointClasses;
}

export type LegendBuilder = (request: LegendRequest) => Legend;

/** Shown for a layer whose builder broke. */
export const NO_LEGEND: Readonly<Legend> = {
  image: null,
  caption: "The legend of this layer could not be made.",
};

/** The config's legend, with what the source type's builder adds or changes. */
export function legendOf(build: LegendBuilder | undefined, request: LegendRequest): Legend {
  return { image: request.cfg.legend?.url ?? null, ...build?.(request) };
}
