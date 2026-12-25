// Which services can draw a layer, over which dates, and whether that meets the window that is asked for. The one answer behind the date tag, the "no data" notice,
// its jump button, the red (i) and the "Services and dates" table, so they never disagree. Pure.
//
// Known facts, best first: coverage.json (own source gone, other services' dates), latest.json (own dates),
// config (`start`/`end` of a fallback, dates in an ended layer's title or note).
import { layerWindow } from "../time/layerWindow";
import { daysOf } from "../time/window";
import { addDays } from "./dates";
import { layerRange, type LayerRange, type RangeSnapshot } from "./layerRange";
import { fallbackAt, chainLength, layerVia } from "./sourceChain";
import { sourceKey } from "./sourceKey";
import { timeTemplate } from "./steps";
import type { IsoDate, LayerConfig, When } from "./types";

/** Why a layer's own source has nothing to show. */
export interface SourceDown {
  state: "removed" | "empty" | "error";
  /** What the server answered, e.g. "HTTP 404". */
  detail?: string;
  /** The day a check first found it so. */
  since?: IsoDate;
}

export interface ServiceSpan {
  /** Position in the layer's chain; 0 = its own source. */
  index: number;
  /** First and last day (or year) with data; null = not known. */
  start: string | null;
  end: string | null;
  /** New days are still being added. */
  growing: boolean;
  down: SourceDown | null;
  /** Days without data between start and end: "2020-05-09" or "2020-06-01/2020-06-04". */
  gaps?: readonly string[];
  /** Its dates include a day of what it would show: of the window it takes, or the last day. */
  covers: boolean;
  /** It is known to miss every one of those days, though it has days before and after them. */
  lacks: boolean;
}

export interface LayerCoverage {
  /** Every service of the layer, in the order they are tried. */
  spans: ServiceSpan[];
  /** First to last day over the services that work. */
  range: LayerRange;
  /** A working service has data for what is asked, or may have it (its dates are unknown). */
  covered: boolean;
  /** No service has any data. */
  none: boolean;
  /** What the layer shows of the window that was asked for, drawn by its own source. */
  when: When;
}

/** What a service publishes about a data set. */
export interface SourceDates {
  start: string;
  end: string;
  gaps?: readonly string[];
}

export interface CoverageFacts {
  own?: RangeSnapshot | null | undefined;
  down?: SourceDown | null | undefined;
  /** Dates by sourceKey(). */
  sources?: Readonly<Record<string, SourceDates>> | undefined;
}

// Ends may be a bare year or month: compare at the precision given.
const from = (start: string | null, d: IsoDate) => !start || d.slice(0, start.length) >= start;
const until = (end: string | null, d: IsoDate) => !end || d.slice(0, end.length) <= end;

/** The first day of the gap that `date` falls in, or null. */
const gapStart = (s: Pick<ServiceSpan, "gaps">, date: IsoDate): IsoDate | null => {
  for (const gap of s.gaps ?? []) {
    const [a = "", b = a] = gap.split("/");
    if (date >= a && date <= b) return a;
  }
  return null;
};

const spanCovers = (s: Pick<ServiceSpan, "start" | "end" | "gaps">, date: IsoDate): boolean =>
  from(s.start, date) && until(s.end, date) && gapStart(s, date) === null;

const pick = (values: (string | null)[], best: (a: string, b: string) => boolean): string | null =>
  values.reduce((a, b) => (a && b ? (best(a, b) ? a : b) : (a ?? b)), null);

/** `when` is what is asked of the layer, and `at` the clock when it was: see `ActiveSources.clock`. */
export function layerCoverage(cfg: LayerConfig, facts: CoverageFacts, when: When, at: Date): LayerCoverage {
  const published = (source: LayerConfig["source"]) => {
    const key = sourceKey(source);
    return key ? facts.sources?.[key] : undefined;
  };
  const spans: ServiceSpan[] = [];
  const shownBy = (index: number) => layerWindow(timeTemplate(layerVia(cfg, index).source), when, at);
  const add = (s: Omit<ServiceSpan, "covers" | "lacks">) => {
    const days = daysOf(shownBy(s.index));
    spans.push({
      ...s,
      covers: days.some((d) => spanCovers(s, d)),
      lacks: days.every((d) => gapStart(s, d) !== null),
    });
  };
  for (let index = 0; index < chainLength(cfg); index++) {
    const f = fallbackAt(cfg, index);
    if (f) {
      const p = published(f.source);
      add({
        index,
        start: f.start ?? p?.start ?? null,
        // Config's end is a hard stop; within it, the service's own newest day says more.
        end: f.end && p ? (p.end < f.end ? p.end : f.end) : (f.end ?? p?.end ?? null),
        growing: !f.end,
        down: null,
        ...(p?.gaps ? { gaps: p.gaps } : {}),
      });
      continue;
    }
    const p = published(cfg.source);
    const own = layerRange(cfg, facts.own ?? (p && { start: p.start, latest: p.end }));
    add({ index, ...own, growing: cfg.status !== "ended", down: facts.down ?? null });
  }
  const working = spans.filter((s) => !s.down);
  return {
    spans,
    range: {
      start: pick(
        working.map((s) => s.start),
        (a, b) => a < b,
      ),
      end: pick(
        working.map((s) => s.end),
        (a, b) => a > b,
      ),
    },
    covered: working.some((s) => s.covers),
    none: !working.length,
    when: shownBy(0),
  };
}

/** The last day with data before `date`, else the last of all; null when no working service gives one. */
export function lastCoveredDay(c: LayerCoverage, date: IsoDate): IsoDate | null {
  const days = c.spans
    .flatMap((s) => {
      if (s.down || s.end?.length !== 10) return [];
      const gap = from(s.start, date) && until(s.end, date) ? gapStart(s, date) : null;
      return gap ? [addDays(gap, -1), s.end] : [s.end];
    })
    .sort();
  return days.filter((d) => d < date).at(-1) ?? days.at(-1) ?? null;
}

/**
 * Whether the layer list shows the dates: what is asked for has no data, or nothing new is coming in (an ended
 * product without a live backup, or one that lives on only in a backup that stops).
 */
export function showsDates(c: LayerCoverage): boolean {
  if (c.none) return true;
  const growing = c.spans.some((s) => !s.down && s.growing);
  return !c.covered || !growing;
}
