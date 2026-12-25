// The words for which services have a layer's data and when: the date tag, its tooltip, the "Services and
// dates" table and the "no data" explanation of the layer description. Pure.
import type { LayerCoverage, ServiceSpan } from "../core/coverage";
import { formatRange } from "../core/layerRange";
import { fallbackAt, layerVia, serviceOf, sourceUrl } from "../core/sourceChain";
import type { Config, LayerConfig, ServiceConfig } from "../core/types";
import { whenText } from "../time/window";
import { formatDay } from "./latestDates";

type Services = Pick<Config, "app" | "services">;

export const NO_DATA = "No data available";

export interface ServiceLine {
  index: number;
  name: string;
  /** The stand-in's own product; the layer's own source has none. */
  product?: string;
  /** "1993-01-04 to 2026-09-06", or "Dates not known". */
  dates: string;
  down: boolean;
  covers: boolean;
}

function nameOf(config: Services, cfg: LayerConfig, index: number): string {
  const via = layerVia(cfg, index);
  const service: ServiceConfig | null = serviceOf(config, via);
  if (service) return service.shortName ?? service.name;
  try {
    return new URL(sourceUrl(via.source) ?? "").host;
  } catch {
    return "This site's saved copy";
  }
}

const datesOf = (s: ServiceSpan) =>
  s.start || s.end ? `${formatRange(s)}${s.gaps?.length ? ", some days missing" : ""}` : "Dates not known";

/** One line per service, in the order they are tried. */
export function serviceLines(config: Services, cfg: LayerConfig, c: LayerCoverage): ServiceLine[] {
  return c.spans.map((s) => {
    const product = fallbackAt(cfg, s.index)?.product;
    return {
      index: s.index,
      name: nameOf(config, cfg, s.index),
      ...(product ? { product } : {}),
      dates: s.down ? "Unavailable at the last check" : datesOf(s),
      down: Boolean(s.down),
      covers: !s.down && s.covers,
    };
  });
}

const unique = (names: string[]) => [...new Set(names)];
const list = (names: string[]) =>
  names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

/** The sentence that says why the dates are shown: what is wrong, and what is left. */
export function finding(config: Services, cfg: LayerConfig, c: LayerCoverage): string {
  const own = nameOf(config, cfg, 0);
  if (c.none) return `${own} is unavailable for this layer at the moment, and no other service has its data.`;
  const parts: string[] = [];
  if (c.spans[0]?.down) {
    const rest = unique(c.spans.filter((s) => !s.down).map((s) => nameOf(config, cfg, s.index)));
    parts.push(
      `${own} is unavailable for this layer at the moment. Only ${rest.length > 1 ? "the backups" : "the backup"} ${list(rest)} ${rest.length > 1 ? "have" : "has"} data.`,
    );
  } else if (cfg.status === "ended") parts.push("This product has ended.");
  if (!c.covered) parts.push(`No data for ${whenText(c.when, formatDay)}.`);
  return parts.join(" ");
}

/** Text of the date tag, and what a screen reader says for it. */
export function tagText(cfg: Pick<LayerConfig, "status">, c: LayerCoverage): { text: string; label: string } {
  if (c.none) return { text: NO_DATA, label: NO_DATA };
  const text = formatRange(c.range);
  const ended = cfg.status === "ended" ? "Product ended. " : "";
  return { text, label: text === "Ended" ? "Product ended" : `${ended}Dates with data: ${text}` };
}

/** Why a layer has no data at all, in plain sentences for the layer description. */
export function whyNoData(config: Services, cfg: LayerConfig, c: LayerCoverage): string[] {
  const own = nameOf(config, cfg, 0);
  const down = c.spans[0]?.down;
  const since = down?.since ? ` The site first saw this on ${formatDay(down.since)}.` : "";
  const answer = down?.detail ? ` (${down.detail})` : "";
  const what = {
    removed: `${own} no longer has this layer's folder: it answers "not found"${answer}.`,
    empty: `${own} still has this layer's folder, but there are no data files in it.`,
    error: `${own} still lists this layer's files, but answers every request for a map with an error${answer}.`,
  }[down?.state ?? "error"];
  return [
    what + since,
    "No other service we know of shows the same measurement, so the map stays empty for this layer on every date. That is why its information icon is red in the layer list.",
    "The server is checked again every few hours. Once the data is back, the layer draws again and the icon returns to normal.",
  ];
}
