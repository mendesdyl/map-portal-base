// Notices (shutdowns, maintenance, data issues): which are active today. Pure; no DOM.

export type Severity = "info" | "warning" | "critical";

export interface NoticeLink {
  text: string;
  url: string;
}

export interface Notice {
  id: string;
  severity: Severity;
  title: string;
  /** Plain text. */
  text: string;
  links?: NoticeLink[];
  /** ISO date (whole day, UTC) or date-time. Absent = no lower bound. */
  start?: string;
  /** ISO date (inclusive, through the end of that UTC day) or date-time. Absent = no upper bound. */
  end?: string;
  dismissible: boolean;
}

export interface NoticesConfig {
  notices: Notice[];
}

const DAY = 86_400_000;

/** Milliseconds for an ISO date or date-time; a bare date as an end bound means the end of that day. */
export function parseBound(s: string | undefined, kind: "start" | "end"): number | null {
  if (s === undefined) return null;
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(s);
  const t = Date.parse(dateOnly ? `${s}T00:00:00Z` : s);
  if (Number.isNaN(t)) return null;
  return dateOnly && kind === "end" ? t + DAY - 1 : t;
}

/** True when `now` is within the notice's start and end (either may be absent). */
export function isActive(n: Pick<Notice, "start" | "end">, now: Date): boolean {
  const t = now.getTime();
  const s = parseBound(n.start, "start");
  const e = parseBound(n.end, "end");
  return (s === null || t >= s) && (e === null || t <= e);
}

const RANK: Readonly<Record<Severity, number>> = { critical: 0, warning: 1, info: 2 };

/**
 * Notices to show as banners: active today, not dismissed (only a dismissible one can be
 * dismissed), critical first, config order within a severity.
 */
export function activeNotices(
  list: readonly Notice[],
  now: Date,
  dismissed: ReadonlySet<string> = new Set(),
): Notice[] {
  return list
    .filter((n) => isActive(n, now) && !(n.dismissible && dismissed.has(n.id)))
    .map((n, i) => ({ n, i }))
    .sort((a, b) => RANK[a.n.severity] - RANK[b.n.severity] || a.i - b.i)
    .map((x) => x.n);
}

/** Active critical notices, dismissed or not: the Help panel always lists them. */
export function criticalNotices(list: readonly Notice[], now: Date): Notice[] {
  return list.filter((n) => n.severity === "critical" && isActive(n, now));
}

/** Only http(s) links are shown. */
export function safeLinks(links: readonly NoticeLink[] | undefined): NoticeLink[] {
  return (links ?? []).filter((l) => /^https?:\/\//i.test(l.url));
}
