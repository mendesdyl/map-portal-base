// Transient status messages ("Loading layer…", errors). Kept out of AppState: not part of the URL.
import type { When } from "../core/types";

export interface StatusMessage {
  level: "info" | "busy" | "error";
  text: string;
  /** Layer uid this message belongs to, so the UI can group or clear it. */
  uid?: string;
  /** Optional button. A message with an action stays until it is dismissed or the action is run. */
  action?: { label: string; run: () => void };
  /** Something that stays true, not something that happened: it has its own place and takes none of the others'. */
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

/**
 * The newest `maxEntries` messages, and beside them the standing ones, so neither ever pushes the other out.
 * `clean` runs over every message's text, e.g. to keep the user's service keys off the screen.
 */
export function createStatusBus(maxEntries = 5, clean: (text: string) => string = (t) => t): StatusBus {
  let entries: StatusEntry[] = [];
  let next = 1;
  const fns = new Set<(l: StatusEntry[]) => void>();
  const emit = () => fns.forEach((f) => f(entries));
  return {
    push(msg) {
      const id = next++;
      const keep = msg.uid ? entries.filter((e) => e.uid !== msg.uid) : entries;
      const all: StatusEntry[] = [...keep, { ...msg, text: clean(msg.text), id, at: Date.now() }];
      const newest = all.filter((e) => !e.standing).slice(-maxEntries);
      entries = all.filter((e) => e.standing || newest.includes(e));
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
