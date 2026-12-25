// What asking somebody gives: something, nothing, or no answer. Kept apart so that a service that is down
// never reads as "there is nothing here".

export type Answer<T> = { kind: "ok"; items: T[] } | { kind: "none" } | { kind: "failed"; reason: string };

/** `ok` with the items, or `none` when there are none. Only for a list that really arrived. */
export function answerOf<T>(items: T[]): Answer<T> {
  return items.length ? { kind: "ok", items } : { kind: "none" };
}

/** `reason` is shown to the user after the name of what was asked: "the service did not answer (HTTP 500)". */
export const failed = (reason: string): Answer<never> => ({ kind: "failed", reason });
