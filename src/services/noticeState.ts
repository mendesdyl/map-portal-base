// Dismissed notice ids of one portal, remembered in its storage and shared by the banner and the Help panel.
import { addId, readIds, type FlagStorage } from "./flags";

export const NOTICES_DISMISSED_KEY = "mp.notices.dismissed.v1";

export interface NoticeState {
  dismissed(): ReadonlySet<string>;
  dismiss(id: string): void;
  subscribe(fn: () => void): () => void;
}

export function createNoticeState(storage: FlagStorage | null): NoticeState {
  let dismissed = readIds(storage, NOTICES_DISMISSED_KEY);
  const fns = new Set<() => void>();
  return {
    dismissed: () => dismissed,
    dismiss(id) {
      dismissed = new Set([...dismissed, ...addId(storage, NOTICES_DISMISSED_KEY, id)]);
      fns.forEach((f) => f());
    },
    subscribe(fn) {
      fns.add(fn);
      return () => fns.delete(fn);
    },
  };
}
