// The user's own keys for services that need one (`key` in config/services.json). A key is typed once, kept in
// this browser only (localStorage, one entry) and added to requests for the service's own https hosts and
// nowhere else. It never goes into the app state, the URL, a status message or a log: see redact().
import type { ServiceConfig } from "../core/types";

export const SERVICE_KEYS_ENTRY = "mp.serviceKeys.v1";
export const REDACTED = "[key]";

export type KeyStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;
type StorageEvents = Pick<Window, "addEventListener" | "removeEventListener">;

export type SetKeyResult =
  /** persisted false: storage is blocked or full, so the key lasts only as long as this tab. */
  { ok: true; persisted: boolean } | { ok: false; error: "empty" | "pattern" };

export interface ServiceKeys {
  get(id: string): string | null;
  set(service: ServiceConfig, value: string): SetKeyResult;
  remove(id: string): { persisted: boolean };
  /** False while the newest change for this service is held only in memory. */
  isPersisted(id: string): boolean;
  /** `text` without any key of this visit, also one that was changed or removed. For anything shown or logged. */
  redact(text: string, services?: ReadonlyMap<string, ServiceConfig>): string;
  /** Called with the service id after its key is added, changed or removed, here or in another tab. */
  subscribe(fn: (id: string) => void): () => void;
  dispose(): void;
}

const TOKEN = /\{key\}|%7Bkey%7D/gi;

/**
 * `url` as it should be requested from `service`. The key is added (query parameter `key.name`, or the
 * `{key}` token) only when the URL is https and its host is listed in `key.hosts`. Otherwise it is not
 * added, and a leftover token is removed.
 */
export function applyKey(url: string, service: ServiceConfig | null | undefined, key: string | null): string {
  const cfg = service?.key;
  if (!cfg) return url;
  if (!key || !mayReceive(url, cfg.hosts)) return url.replace(TOKEN, "");
  const encoded = encodeURIComponent(key);
  if (cfg.in === "token") return url.replace(TOKEN, () => encoded);
  const clean = url.replace(TOKEN, "");
  if (!cfg.name) return clean;
  const hashAt = clean.indexOf("#");
  const hash = hashAt < 0 ? "" : clean.slice(hashAt);
  const [path = "", ...query] = (hashAt < 0 ? clean : clean.slice(0, hashAt)).split("?");
  const name = encodeURIComponent(cfg.name);
  // Appended by hand: URLSearchParams would re-encode the rest of the query, which tile servers notice.
  const kept = query
    .join("?")
    .split("&")
    .filter((p) => p !== "" && p !== name && !p.startsWith(`${name}=`));
  return `${path}?${[...kept, `${name}=${encoded}`].join("&")}${hash}`;
}

function mayReceive(url: string, hosts: string[]): boolean {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && hosts.includes(u.host);
  } catch {
    return false;
  }
}

/** Thrown for a request that cannot be made because the user has not given the key it needs. */
export class NoKey extends Error {}

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Finds these keys however they are written: each character as it is or percent-encoded, once or more often, for
 * what one browser encodes another leaves, and an error may quote an address that holds an address.
 */
function anyFormOf(keys: string[]): RegExp {
  const utf8 = new TextEncoder();
  const encoded = (byte: number) => {
    const hex = byte.toString(16).padStart(2, "0");
    return `%(?:25)*${hex.replace(/[a-f]/g, (c) => `[${c}${c.toUpperCase()}]`)}`;
  };
  const either = (char: string) =>
    `(?:${escaped(char)}|${[...utf8.encode(char)].map(encoded).join("")}${char === " " ? "|\\+" : ""})`;
  // The longest first: a key can be the beginning of another one.
  const longestFirst = [...keys].sort((a, b) => b.length - a.length);
  return new RegExp(longestFirst.map((key) => [...key].map(either).join("")).join("|"), "g");
}

/** `text` without the value of the service's key parameter, whatever it is. */
function redactParameter(text: string, service: ServiceConfig | null | undefined): string {
  const name = service?.key?.in === "query" ? service.key.name : undefined;
  if (!name) return text;
  // An apostrophe ends the address, unless more of the value follows.
  const value = `(?:[^&#\\s"']|'(?=[^&#\\s"'(){}<>,;:.\\]]))+`;
  return text.replace(
    new RegExp(`([?&]${escaped(encodeURIComponent(name))}=)${value}`, "g"),
    `$1${REDACTED}`,
  );
}

/** `text` without `key`, plain or encoded, and without the value of the service's key parameter. */
export function redactKey(text: string, service?: ServiceConfig | null, key?: string | null): string {
  return redactParameter(key ? text.replace(anyFormOf([key]), REDACTED) : text, service);
}

/** What to show for a saved key: the last 4 characters, or nothing of a short one. */
export function maskKey(key: string): string {
  return key.length >= 8 ? `••••${key.slice(-4)}` : "••••";
}

function matches(pattern: string | undefined, value: string): boolean {
  if (!pattern) return true;
  try {
    return new RegExp(pattern).test(value);
  } catch {
    return true; // validate-config rejects a bad pattern; never lock the user out over one
  }
}

/** `entryName` is what the entry is called in `storage` events, when the storage writes it under another name. */
export function createServiceKeys(
  storage: KeyStorage | null,
  events?: StorageEvents,
  entryName = SERVICE_KEYS_ENTRY,
): ServiceKeys {
  const listeners = new Set<(id: string) => void>();
  const emit = (id: string) => [...listeners].forEach((fn) => fn(id));
  /** Changes storage would not take (null = removed). They win over what is stored. */
  const unsaved = new Map<string, string | null>();

  /** The stored keys; null when storage cannot be read. */
  const read = (): Map<string, string> | null => {
    let raw: string | null;
    try {
      if (!storage) return null;
      raw = storage.getItem(SERVICE_KEYS_ENTRY);
    } catch {
      return null;
    }
    try {
      const data: unknown = JSON.parse(raw ?? "{}");
      const entries = data && typeof data === "object" ? Object.entries(data) : [];
      return new Map(entries.filter((e): e is [string, string] => typeof e[1] === "string" && e[1] !== ""));
    } catch {
      return new Map();
    }
  };
  let stored = read() ?? new Map<string, string>();

  /** Every key of this visit: a request with one that the user removed can still fail, and quote it. In memory only. */
  const seen = new Map<string, Set<string>>();
  const remember = () => {
    for (const [id, key] of [...stored, ...unsaved])
      if (key) seen.set(id, (seen.get(id) ?? new Set()).add(key));
  };
  remember();

  const get = (id: string) => (unsaved.has(id) ? (unsaved.get(id) ?? null) : (stored.get(id) ?? null));

  /** Run `apply`, then tell subscribers which keys differ (including ones another tab changed). */
  const announce = (apply: () => void) => {
    const ids = () => [...stored.keys(), ...unsaved.keys()];
    const before = new Map(ids().map((id) => [id, get(id)]));
    apply();
    remember();
    for (const id of new Set([...before.keys(), ...ids()]))
      if (get(id) !== (before.get(id) ?? null)) emit(id);
  };

  const change = (id: string, value: string | null): boolean => {
    let persisted = false;
    announce(() => {
      stored = read() ?? stored; // another tab may have written since
      const next = new Map(stored);
      for (const [k, v] of [...unsaved, [id, value] as const]) {
        if (v === null) next.delete(k);
        else next.set(k, v);
      }
      try {
        if (storage) {
          if (next.size) storage.setItem(SERVICE_KEYS_ENTRY, JSON.stringify(Object.fromEntries(next)));
          else storage.removeItem(SERVICE_KEYS_ENTRY);
          persisted = true;
        }
      } catch {
        /* blocked or full: kept in memory below */
      }
      if (persisted) {
        stored = next;
        unsaved.clear();
      } else unsaved.set(id, value);
    });
    return persisted;
  };

  const onStorage = (e: StorageEvent) => {
    // key null: the other tab cleared all of storage.
    if (e.key !== null && e.key !== entryName) return;
    const next = read();
    if (next) announce(() => (stored = next));
  };
  events?.addEventListener("storage", onStorage);

  return {
    get,
    set(service, value) {
      const key = value.trim();
      if (!key) return { ok: false, error: "empty" };
      if (!matches(service.key?.pattern, key)) return { ok: false, error: "pattern" };
      return { ok: true, persisted: change(service.id, key) };
    },
    remove: (id) => ({ persisted: change(id, null) }),
    isPersisted: (id) => !unsaved.has(id),
    redact(text, services) {
      if (!seen.size) return text;
      const keys = [...seen.values()].flatMap((of) => [...of]);
      return [...seen.keys()].reduce(
        (out, id) => redactParameter(out, services?.get(id)),
        text.replace(anyFormOf(keys), REDACTED),
      );
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    dispose() {
      events?.removeEventListener("storage", onStorage);
      listeners.clear();
    },
  };
}
