// Transient status messages ("Loading layer…", errors). Kept out of AppState: not part of the URL.
import type { When } from "../core/types";

export interface StatusMessage {
  level: "info" | "busy" | "error";
  text: string;
  /** Layer uid this message belongs to, so the UI can group or clear it. */
  uid?: string;
  /** Optional button. A message with an action stays until it is dismissed or the action is run. */
  action?: { label: string; run: () => void };
  /**
   * Something that stays true, not something that happened: it stays until it is dismissed or taken back, has its own
   * place and takes none of the others'.
   */
  standing?: boolean;
  /**
   * Set when the message means "this layer has no data for this date". These are not shown in the status
   * bar at the top: the no-data notice above the date bar renders them (with a jump to the last day).
   * `when` is what the layer shows of the window that is asked for.
   * `layerUid` names the layer instance when the message's own `uid` is a different key.
   */
  noData?: { layerId: string; when: When; layerUid?: string };
}

export interface StatusEntry extends StatusMessage {
  id: number;
  at: number;
}

export interface StatusBus {
  push(msg: StatusMessage): number;
  clear(id: number): void;
  /** Remove every message for a layer uid (e.g. when it finishes loading). */
  clearFor(uid: string): void;
  list(): StatusEntry[];
  subscribe(fn: (list: StatusEntry[]) => void): () => void;
}

/** Says something and goes away by itself. */
export const isBrief = (msg: StatusMessage) => msg.level !== "error" && !msg.action && !msg.standing;

/**
 * About `maxEntries` messages, and beside them the standing ones. When there are more, the oldest goes that only says
 * something in passing ("Loading…"), and then the oldest that belongs to no layer. What a layer still says (it failed,
 * it needs a key) stays until the layer takes it back, however many there are, and so does the newest message.
 * `clean` runs over every message's text, e.g. to keep the user's service keys off the screen.
 */
export function createStatusBus(maxEntries = 5, clean: (text: string) => string = (t) => t): StatusBus {
  let entries: StatusEntry[] = [];
  let next = 1;
  const fns = new Set<(l: StatusEntry[]) => void>();
  const emit = () => fns.forEach((f) => f(entries));
  const makeRoom = () => {
    while (entries.filter((e) => !e.standing).length > maxEntries) {
      const older = entries.slice(0, -1).filter((e) => !e.standing);
      const goes = older.find(isBrief) ?? older.find((e) => !e.uid);
      if (!goes) return;
      entries = entries.filter((e) => e !== goes);
    }
  };
  return {
    push(msg) {
      const said = { ...msg, text: clean(msg.text), at: Date.now() };
      // A layer that fails in the same way again: nothing on the page moves, and nobody hears it twice.
      const same = entries.find((e) => msg.uid && e.uid === msg.uid && e.text === said.text);
      if (same?.level === msg.level && !(msg.level === "info" && isBrief(msg))) {
        entries = entries.map((e) => (e === same ? { ...said, id: e.id } : e));
        emit();
        return same.id;
      }
      const id = next++;
      entries = [...entries.filter((e) => !msg.uid || e.uid !== msg.uid), { ...said, id }];
      makeRoom();
      emit();
      return id;
    },
    clear(id) {
      const before = entries.length;
      entries = entries.filter((e) => e.id !== id);
      if (entries.length !== before) emit();
    },
    clearFor(uid) {
      const before = entries.length;
      entries = entries.filter((e) => e.uid !== uid);
      if (entries.length !== before) emit();
    },
    list: () => entries,
    subscribe(fn) {
      fns.add(fn);
      return () => fns.delete(fn);
    },
  };
}
