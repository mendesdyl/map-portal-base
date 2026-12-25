// State used when the URL names nothing: config defaults plus one featured layer picked at random.
import { dayWindow } from "../time/window";
import { makeInstance } from "./actions";
import { addDays, latestDate } from "./dates";
import type { AppState, Config } from "./types";

export function defaultState(
  config: Config,
  now: Date = new Date(),
  random: () => number = Math.random,
): AppState {
  const { app } = config;
  const featured = app.featuredLayers.filter((id) => config.layers.has(id));
  const pick = featured.length ? featured[Math.floor(random() * featured.length)] : undefined;
  const layers = pick ? [makeInstance(pick)] : [];
  return {
    view: { center: app.view.center, zoom: app.view.zoom },
    when: dayWindow(addDays(latestDate(now), -app.defaultDaysBack)),
    basemap: app.defaultBasemap,
    layers,
    selected: layers[0]?.uid ?? null,
  };
}
