// Pure page logic for the point popup: which "pages" the stepper walks through, and which one stays current
// when pages arrive late (ArcGIS queries) or the list changes. No DOM, no OL.

/** The one page that holds every gridded value row. */
export const VALUES_KEY = "values";

export type PopupPage =
  | { kind: "feature"; key: string; uid: string; cardKey: string; layerTitle: string }
  | { kind: "values"; key: typeof VALUES_KEY };

export interface PageSection {
  uid: string;
  order: number;
  title: string;
  cards: { key: string }[];
}

/**
 * Feature pages first (layers in draw order, top first; within a layer, hit order), then "Values" when there are
 * gridded rows. Keys are stable across renders: `uid` plus the card key, with `#n` added to a repeated key.
 */
export function popupPages(valueRows: number, sections: PageSection[]): PopupPage[] {
  const pages: PopupPage[] = [];
  const seen = new Set<string>();
  for (const s of [...sections].sort((a, b) => a.order - b.order)) {
    for (const c of s.cards) {
      const base = pageKey(s.uid, c.key);
      let key = base;
      for (let n = 2; seen.has(key); n++) key = `${base}#${n}`;
      seen.add(key);
      pages.push({ kind: "feature", key, uid: s.uid, cardKey: c.key, layerTitle: s.title });
    }
  }
  if (valueRows > 0) pages.push({ kind: "values", key: VALUES_KEY });
  return pages;
}

interface Asked {
  layer: string;
  order: number;
  title: string;
  /** The hours or days it was asked about; empty for a layer without time. */
  when?: string;
  state: "loading" | "ready" | "none" | "failed" | "unknown";
}

/**
 * The lines that account for the services asked: titles still being checked, titles with nothing here and the time
 * that this is about, and the failures. A layer that shows something else already (`rows` are the values) is not said to have nothing, and one of
 * which nobody knows is not mentioned.
 */
export function accountFor<S extends Asked>(sections: S[], rows: { uid: string }[]) {
  const all = [...sections].sort((a, b) => a.order - b.order);
  const shows = new Set([
    ...rows.map((r) => r.uid),
    ...all.filter((s) => s.state !== "none" && s.state !== "unknown").map((s) => s.layer),
  ]);
  const titles = (list: S[], name = (s: S) => s.title) => [...new Set(list.map(name))];
  // There may be something on another day.
  const dated = (s: S) => (s.when ? `${s.title} (${s.when})` : s.title);
  return {
    checking: titles(all.filter((s) => s.state === "loading")),
    nothingHere: titles(
      all.filter((s) => s.state === "none" && !shows.has(s.layer)),
      dated,
    ),
    failed: all.filter((s) => s.state === "failed"),
  };
}

export const pageKey = (uid: string, cardKey: string) => `${uid}\u0000${cardKey}`;

/**
 * The index of the current page: the page with `key` when it still exists (so a page that arrives earlier in the
 * list does not move the user), else the old index limited to the list. -1 for an empty list.
 */
export function currentPageIndex(pages: { key: string }[], key: string | null, lastIndex: number): number {
  if (pages.length === 0) return -1;
  const i = key === null ? -1 : pages.findIndex((p) => p.key === key);
  return i >= 0 ? i : Math.max(0, Math.min(lastIndex, pages.length - 1));
}

/** "2 of 5". */
export const pageCount = (index: number, total: number) => `${index + 1} of ${total}`;

/** The step a key asks for, or 0: Left/Right without modifiers, never while typing in a field. */
export function stepForKey(
  e: Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey">,
  typing: boolean,
): -1 | 0 | 1 {
  if (typing || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return 0;
  return e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0;
}
