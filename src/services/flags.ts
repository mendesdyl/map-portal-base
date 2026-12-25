// Small "seen / dismissed" flags kept in localStorage (never in the URL). Every function takes the
// storage so it can be tested in Node, and tolerates a missing or blocked one.

export type FlagStorage = Pick<Storage, "getItem" | "setItem">;

export function readIds(storage: FlagStorage | null, key: string): Set<string> {
  try {
    const v: unknown = JSON.parse(storage?.getItem(key) ?? "[]");
    return new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
  } catch {
    return new Set();
  }
}

export function addId(storage: FlagStorage | null, key: string, id: string): Set<string> {
  const ids = readIds(storage, key);
  ids.add(id);
  try {
    storage?.setItem(key, JSON.stringify([...ids]));
  } catch {
    /* full or blocked: the flag lasts until reload */
  }
  return ids;
}

export function hasFlag(storage: FlagStorage | null, key: string): boolean {
  try {
    return storage?.getItem(key) === "1";
  } catch {
    return false;
  }
}

export function setFlag(storage: FlagStorage | null, key: string): void {
  try {
    storage?.setItem(key, "1");
  } catch {
    /* ignore */
  }
}
