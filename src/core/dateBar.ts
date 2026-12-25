// Pure helpers for the date bar's To control and collapsed pill (no DOM, no Lit).
import type { IsoDate } from "./types";

/** The To control starts open only when a range end is already set (e.g. `d2=` in the URL). */
export function initialToOpen(dateEnd: IsoDate | null): boolean {
  return dateEnd !== null;
}

/** Accessible name and tooltip of the calendar button that shows / hides the To control. */
export function toToggleLabel(open: boolean, dateEnd: IsoDate | null): string {
  if (open) return "Hide To date";
  return dateEnd ? `Show To date (${dateEnd})` : "Show To date";
}

/** True when the To control is hidden but a range end is still in effect (the button shows a dot). */
export function toHiddenWithValue(open: boolean, dateEnd: IsoDate | null): boolean {
  return !open && dateEnd !== null;
}

/** Text of the collapsed pill: the date, plus the UTC time when a sub-daily layer is active. */
export function pillText(date: IsoDate, time: string | null, subDaily: boolean): string {
  return subDaily && time ? `${date} ${time}` : date;
}

/** Accessible name of the pill (starts with its visible text). */
export function pillLabel(text: string, subDaily: boolean): string {
  return `${text}${subDaily ? " UTC" : ""}, show date bar`;
}

export const COLLAPSED_KEY = "mp.datebar.collapsed";

/** What the preference needs of a browser's storage. */
interface Store {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** Read the remembered collapsed preference; storage errors (private mode) mean "not collapsed". */
export function readCollapsed(store: Store | null): boolean {
  try {
    return store?.getItem(COLLAPSED_KEY) === "1";
  } catch {
    return false;
  }
}

export function writeCollapsed(store: Store | null, collapsed: boolean): void {
  try {
    if (collapsed) store?.setItem(COLLAPSED_KEY, "1");
    else store?.removeItem(COLLAPSED_KEY);
  } catch {
    /* preference only; ignore */
  }
}

/**
 * Is the bar shown as its pill? The saved preference wins; otherwise a short viewport (at or below
 * `compact`, see app.json ui.dateBar.collapseBelowHeight) collapses it, unless the user opened it
 * for this visit (`peek`). `reveal` (a layer with hours and minutes was just added) opens it whatever
 * the rest says, until the user retracts it again. The preference itself is never changed by the
 * automatic rules.
 */
export function isCollapsed(pref: boolean, compact: boolean, peek: boolean, reveal = false): boolean {
  return !reveal && (pref || (compact && !peek));
}

/**
 * Did a layer with hours and minutes just arrive? True when `next` holds an instance uid that `prev`
 * did not. `prev` null is the first look (page load): never a reveal, so a link keeps the saved choice.
 */
export function gainedSubDaily(prev: readonly string[] | null, next: readonly string[]): boolean {
  if (prev === null) return false;
  const had = new Set(prev);
  return next.some((uid) => !had.has(uid));
}

/** CSS media query that matches while the viewport is shorter than `px` (null when the rule is off). */
export function compactQuery(px: number): string | null {
  return px > 0 ? `(max-height: ${Math.ceil(px) - 1}px)` : null;
}
