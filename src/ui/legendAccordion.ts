// Accordion state for the legend: at most one layer's entry is open. Pure, so it is unit-tested.
// `uids` are the active layers in add order (the most recently added is last).

export interface Accordion {
  /** The open entry, or null when all are closed. */
  open: string | null;
  /** The most recently added layer last time we looked; a different one means a layer was added. */
  newest: string | null;
}

export const initialAccordion: Readonly<Accordion> = { open: null, newest: null };

/** Re-sync after the layer list changed: a newly added layer opens; a removed open one falls back. */
export function syncAccordion(acc: Accordion, uids: readonly string[]): Accordion {
  const newest = uids.length ? (uids[uids.length - 1] ?? null) : null;
  if (newest !== acc.newest) return { open: newest, newest };
  if (acc.open !== null && !uids.includes(acc.open)) return { open: newest, newest };
  return acc;
}

/** Click on a layer's name: open it (closing any other) or close it when already open. */
export function toggleAccordion(acc: Accordion, uid: string): Accordion {
  return { ...acc, open: acc.open === uid ? null : uid };
}
