// Dismissed notice ids, remembered in localStorage and shared by the banner and the Help panel.
import { addId, browserStorage, readIds } from "./flags";

export const NOTICES_DISMISSED_KEY = "mp.notices.dismissed.v1";

let dismissed: Set<string> | null = null;
const listeners = new Set<() => void>();

export function dismissedNotices(): ReadonlySet<string> {
  dismissed ??= readIds(browserStorage(), NOTICES_DISMISSED_KEY);
  return dismissed;
}

export function dismissNotice(id: string): void {
  dismissed = addId(browserStorage(), NOTICES_DISMISSED_KEY, id);
  listeners.forEach((f) => f());
}

export function onNoticesChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}
