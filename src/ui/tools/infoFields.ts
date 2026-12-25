// Info dialog content, derived only from a layer's config (and the latest-date snapshot).
// Pure: no DOM, so the field mapping is unit-testable.
import { fallbackAt, sourceUrl } from "../../core/sourceChain";
import type { Config, LayerConfig, LayerFallback, LayerSource, ServiceConfig } from "../../core/types";
import { dataTypeName } from "../../core/versionTag";
import { formatDay } from "../../services/latestDates";

export interface InfoLink {
  label: string;
  url: string;
}

export interface InfoContent {
  title: string;
  description?: string;
  sampleImage?: string;
  /** Label/value rows (coverage, time step, units, ...). */
  facts: { label: string; value: string; kind?: "units" }[];
  links: InfoLink[];
  /** True when config links a coverage document for the layer's own data. */
  coverageDoc: boolean;
}

const UNITS: Readonly<Record<string, [string, string]>> = {
  D: ["day", "days"],
  M: ["month", "months"],
  Y: ["year", "years"],
};

/** "P1D" → "Daily", "P8D" → "8-day", "PT10M" → "10-minute", "P1M" → "Monthly". */
export function describeStep(step: string | undefined): string | undefined {
  const m = /^P(?:(\d+)([YMD]))?(?:T(?:(\d+)H)?(?:(\d+)M)?)?$/.exec(step ?? "");
  if (!m) return undefined;
  const [, n, u, h, min] = m;
  if (n && u) {
    if (n === "1") return { D: "Daily", M: "Monthly", Y: "Yearly" }[u];
    return `${n}-${UNITS[u]?.[0] ?? u}`;
  }
  if (h) return h === "1" ? "Hourly" : `${h}-hour`;
  if (min) return `${min}-minute`;
  return undefined;
}

/** Normalise a DOI field ("doi.org/10...", "http://dx.doi.org/...", a publisher URL) to an https URL. */
export function doiUrl(doi: string): string {
  const d = doi.trim();
  if (/^https?:\/\//i.test(d)) return d.replace(/^http:\/\//i, "https://");
  if (/^(dx\.)?doi\.org\//i.test(d)) return `https://${d}`;
  if (/^10\.\d{4,}\//.test(d)) return `https://doi.org/${d}`;
  return d;
}

/** `fallback`: the replacement drawing the layer now; its step replaces the layer's own. */
export function infoContent(
  cfg: LayerConfig,
  latest?: string,
  fallback: LayerFallback | null = null,
  /** Whether a source is painted in the layer's own colours (SourceTraits). */
  repainted: (source: LayerSource) => boolean = () => false,
): InfoContent {
  const links: InfoLink[] = [];
  const add = (label: string, url: string | undefined) => {
    if (url && /^https?:\/\//i.test(url)) links.push({ label, url });
  };
  add("Product page", cfg.info?.url);
  if (cfg.info?.doi) add("DOI", doiUrl(cfg.info.doi));
  add("Metadata", cfg.info?.metadataUrl);
  add("Coverage document", cfg.info?.coverageUrl);

  const facts: InfoContent["facts"] = [];
  const source = fallback?.source ?? cfg.source;
  const time = "time" in source ? source.time : undefined;
  const step = describeStep(time?.step);
  if (step) facts.push({ label: "Time step", value: step });
  // Of the product drawn: a replacement never inherits the layer's own.
  const { version, dataType } = fallback ?? cfg;
  if (version) facts.push({ label: "Version", value: version });
  if (dataType) facts.push({ label: "Data type", value: dataTypeName(dataType) });
  if (latest && !fallback) facts.push({ label: "Latest available", value: latest });
  // A replacement that paints its own colours has no values in the layer's units.
  if (cfg.style?.units && (!fallback || repainted(fallback.source)))
    facts.push({ label: "Units", value: cfg.style.units, kind: "units" });
  if (cfg.status !== "active") facts.push({ label: "Status", value: cfg.statusNote ?? cfg.status });
  // The service in use has its own "Credit" row; this one is only for layers credited by nothing else.
  if (cfg.attribution && !fallback) facts.push({ label: "Source", value: cfg.attribution });

  return {
    title: cfg.title,
    ...(cfg.description ? { description: cfg.description } : {}),
    ...(cfg.info?.sampleImage ? { sampleImage: cfg.info.sampleImage } : {}),
    facts,
    links,
    coverageDoc: Boolean(cfg.info?.coverageUrl),
  };
}

export interface ServiceRef {
  /** The service's name, or the host name when config does not describe it. */
  name: string;
  url?: string;
}

export interface ServiceRows {
  via: ServiceRef;
  /** Set when a replacement draws the layer. */
  fallback?: { product: string; url?: string; differs?: string; usual: string };
  credit?: string;
  licenceUrl?: string;
}

type Services = Pick<Config, "app" | "services">;

function refOf(config: Services, source: LayerConfig["source"], id: string | undefined): ServiceRef {
  const url = sourceUrl(source);
  let host = "";
  try {
    host = url ? new URL(url).host : "";
  } catch {
    // A path on this site.
  }
  const service = config.services?.get(id ?? config.app.hosts[host]?.service ?? "");
  if (service) return { name: service.name, url: service.url };
  return host ? { name: host, url: `https://${host}/` } : { name: "This site's saved copy" };
}

function serviceConfig(config: Services, cfg: LayerConfig, index: number): ServiceConfig | undefined {
  const f = fallbackAt(cfg, index);
  let id = f?.service ?? cfg.service;
  if (!id) {
    try {
      id = config.app.hosts[new URL(sourceUrl(cfg.source) ?? "").host]?.service;
    } catch {
      return undefined;
    }
  }
  return config.services?.get(id ?? "");
}

/** Who draws the layer when the service at chain position `index` is in use, and what comes after it. */
export function serviceRows(config: Services, cfg: LayerConfig, index: number): ServiceRows {
  const f = fallbackAt(cfg, index);
  const service = serviceConfig(config, cfg, index);
  const usual = refOf(config, cfg.source, cfg.service);
  const credit = f?.attribution ?? service?.attribution;
  return {
    via: f ? refOf(config, f.source, f.service) : usual,
    ...(f
      ? {
          fallback: {
            product: f.product,
            ...(f.url ? { url: f.url } : {}),
            ...(f.differs ? { differs: f.differs } : {}),
            usual: usual.name,
          },
        }
      : {}),
    ...(credit ? { credit } : {}),
    ...(service?.licenseUrl ? { licenceUrl: service.licenseUrl } : {}),
  };
}

/** `text` in pieces, DOI addresses marked as links. */
export function doiPieces(text: string): { text: string; url?: string }[] {
  return text
    .split(/(https?:\/\/(?:dx\.)?doi\.org\/[^\s,;]*[^\s,;.)\]])/i)
    .filter(Boolean)
    .map((t) => (/^https?:\/\/(dx\.)?doi\.org\//i.test(t) ? { text: t, url: doiUrl(t) } : { text: t }));
}

/** [w, s, e, n] as "180°W to 180°E, 90°S to 90°N". */
export function formatArea([w, s, e, n]: [number, number, number, number]): string {
  const deg = (v: number, plus: string, minus: string) => {
    const a = Math.round(Math.abs(v) * 100) / 100;
    return a === 0 ? "0°" : `${a}°${v < 0 ? minus : plus}`;
  };
  return `${deg(w, "E", "W")} to ${deg(e, "E", "W")}, ${deg(s, "N", "S")} to ${deg(n, "N", "S")}`;
}

export interface Coverage {
  start?: string;
  end?: string;
  extent?: [number, number, number, number];
}

/** Rows for a layer whose own files are out of reach: what is known of them is the past. */
export function withoutOwn(facts: InfoContent["facts"]): InfoContent["facts"] {
  return facts
    .filter((f) => f.label !== "Latest available")
    .map((f) => (f.label === "Time coverage" ? { ...f, label: "Last known dates" } : f));
}

/** "Time coverage" and "Area covered" rows. The first of `sources` to give a value wins. */
export function coverageFacts(...sources: (Coverage | undefined)[]): InfoContent["facts"] {
  const timed = sources.find((c) => c?.start || c?.end);
  const extent = sources.find((c) => c?.extent)?.extent;
  const facts: InfoContent["facts"] = [];
  if (timed) {
    const { start, end } = timed;
    const value = start
      ? `${formatDay(start)} to ${end ? formatDay(end) : "present"}`
      : `up to ${formatDay(end as string)}`;
    facts.push({ label: "Time coverage", value });
  }
  if (extent) facts.push({ label: "Area covered", value: formatArea(extent) });
  return facts;
}
