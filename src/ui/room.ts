// Who gives way when the portal has too little height for all that floats on the map. Pure; roomKeeper.ts measures.
//
// A failure comes first and keeps its height. Then what the user opened: a panel, the date bar, the legend; it shrinks
// and scrolls once the rest is gone. All the rest is put aside, the least important first, and comes back by itself.

/** Rows that can be put aside, the first to go first. */
const ORDER = [
  "coords", // with the scale lines
  "offer", // of the tour, also in Help
  "brief", // "Loading …"
  "zoom", // also with + and -, the wheel and two fingers
  "notices", // a button beside the icons brings them back
  "tools",
  "legend",
  "nodata",
  "pill",
] as const;
/** The part of it that nobody presses, or that is elsewhere too. */
const IDLE: readonly string[] = ["coords", "offer", "brief"];
/** What goes before anything shrinks: that, and what can be done in another way. */
export const FIRST: readonly string[] = [...IDLE, "zoom"];
export type Part = (typeof ORDER)[number] | "rail";

export interface Room {
  /** What is not shown for now. */
  aside: ReadonlySet<Part>;
  /** What shrinks: 0 nothing, 1 notices, 2 also what the user opened, 3 also the failures. */
  squeeze: 0 | 1 | 2 | 3;
}

/**
 * The room in which most is shown. `fits` tries one: it puts it on the page and looks. `opened` names the parts that
 * the user opened.
 */
export function makeRoom(fits: (room: Room) => boolean, opened: ReadonlySet<Part>): Room {
  const rest = ORDER.filter((p) => !opened.has(p));
  /** As few of `parts` aside as it takes, or null. */
  const some = (
    squeeze: Room["squeeze"],
    parts: readonly Part[],
    always: readonly Part[] = [],
  ): Room | null => {
    const aside = new Set<Part>(always);
    const ok = () => fits({ aside, squeeze });
    let enough = ok();
    for (const part of parts) {
      if (enough) break;
      aside.add(part);
      enough = ok();
    }
    if (!enough) return null;
    // What went for nothing comes back, the most important first.
    for (const part of parts.filter((p) => aside.has(p)).reverse()) {
      aside.delete(part);
      if (!ok()) aside.add(part);
    }
    return { aside, squeeze };
  };
  // Before a message shrinks, what says least goes: that is worth less than the end of a sentence.
  const [idle, others] = [rest.filter((p) => IDLE.includes(p)), rest.filter((p) => !IDLE.includes(p))];
  // Notices go before the icons: the button that opens and closes them is there.
  const used = ORDER.filter((p) => opened.has(p));
  const last: Part[] = [
    ...used.filter((p) => p === "notices"),
    "rail",
    ...used.filter((p) => p !== "notices"),
  ];
  const room = some(
    0,
    rest.filter((p) => FIRST.includes(p)),
  ) ??
    some(1, others, idle) ??
    some(2, last, rest) ?? { aside: new Set<Part>([...rest, "rail"]), squeeze: 3 as const };
  fits(room); // the last one tried may be another
  return room;
}
