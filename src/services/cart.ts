// Download cart: URLs kept in sessionStorage, listed, downloaded one after another 300 ms apart ("Download
// all"), saved as a wget script and cleared. Pure apart from the Storage it is given.

export interface CartItem {
  url: string;
  /** Name the file is saved under (also used by the wget script). */
  filename: string;
  /** What the user sees in the list, e.g. "Sea surface temperature, 2026-01-08". */
  label: string;
  /** Layer title and the rest of the label ("2026-01-08, full file"). Absent on items saved by older versions. */
  title?: string;
  detail?: string;
  /** Which of the layer's downloads it is (`DownloadConfig.id`). */
  method: string;
}

/** What to show for an item: "Title, detail" when stored, else the stored label (older items). */
export function itemLabel(i: CartItem): string {
  return i.title && i.detail ? `${i.title}, ${i.detail}` : i.label;
}

export type CartStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export interface CartStore {
  list(): readonly CartItem[];
  /** False when the URL is already in the cart. */
  add(item: CartItem): boolean;
  remove(url: string): void;
  clear(): void;
  subscribe(fn: (items: readonly CartItem[]) => void): () => void;
}

export const CART_KEY = "mp.cart";
/** Pause between the downloads of "Download all", so the browser starts every one. */
export const DOWNLOAD_DELAY_MS = 300;

function isItem(x: unknown): x is CartItem {
  const o = x as Record<string, unknown> | null;
  return (
    typeof o === "object" &&
    o !== null &&
    typeof o["url"] === "string" &&
    typeof o["filename"] === "string" &&
    typeof o["label"] === "string" &&
    typeof o["method"] === "string"
  );
}

function load(storage: CartStorage | null, key: string): CartItem[] {
  try {
    const raw = storage?.getItem(key);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter(isItem) : [];
  } catch {
    return [];
  }
}

/** `storage` null (private mode, no sessionStorage) keeps the cart in memory only. */
export function createCart(storage: CartStorage | null, key: string = CART_KEY): CartStore {
  let items = load(storage, key);
  const fns = new Set<(i: readonly CartItem[]) => void>();
  const commit = (next: CartItem[]) => {
    items = next;
    try {
      if (next.length) storage?.setItem(key, JSON.stringify(next));
      else storage?.removeItem(key);
    } catch {
      // Storage full or blocked: the in-memory cart still works for this page.
    }
    fns.forEach((f) => f(items));
  };
  return {
    list: () => items,
    add(item) {
      if (items.some((i) => i.url === item.url)) return false;
      commit([...items, item]);
      return true;
    },
    remove(url) {
      if (items.some((i) => i.url === url)) commit(items.filter((i) => i.url !== url));
    },
    clear() {
      if (items.length) commit([]);
    },
    subscribe(fn) {
      fns.add(fn);
      return () => fns.delete(fn);
    },
  };
}

/** One URL per line. */
export function urlList(items: readonly CartItem[]): string {
  return items.map((i) => i.url).join("\n") + (items.length ? "\n" : "");
}

const shq = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;

/** Unique file names: a second "x.nc" becomes "x_2.nc". */
export function uniqueNames(items: readonly CartItem[]): string[] {
  const seen = new Map<string, number>();
  return items.map((i) => {
    const n = (seen.get(i.filename) ?? 0) + 1;
    seen.set(i.filename, n);
    if (n === 1) return i.filename;
    const dot = i.filename.lastIndexOf(".");
    return dot > 0 ? `${i.filename.slice(0, dot)}_${n}${i.filename.slice(dot)}` : `${i.filename}_${n}`;
  });
}

/** File name of the wget script: "My Portal" saves "My_Portal_wget_list.sh". */
export const scriptName = (site: string): string =>
  `${site.replace(/[^A-Za-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "portal"}_wget_list.sh`;

/** Shell script that fetches every item with wget (resumable, keeps the suggested file names). */
export function wgetScript(items: readonly CartItem[], site: string): string {
  const names = uniqueNames(items);
  const lines = items.map((i, k) => `wget -c -O ${shq(names[k] ?? i.filename)} ${shq(i.url)}`);
  return [
    "#!/bin/sh",
    `# ${site.replace(/\s+/g, " ")} download list: ${items.length} item${items.length === 1 ? "" : "s"}`,
    ...lines,
    "",
  ].join("\n");
}

/**
 * Run `act` on each item in order with `delayMs` between them (not after the last). `sleep` is
 * injected so tests don't wait. `onProgress(done, total)` fires after each item. Stops when
 * `signal` aborts.
 */
export async function runSequential(
  items: readonly CartItem[],
  act: (item: CartItem) => void,
  opts: {
    delayMs?: number;
    sleep?: (ms: number) => Promise<void>;
    onProgress?: (done: number, total: number) => void;
    signal?: { aborted: boolean };
  } = {},
): Promise<number> {
  const delay = opts.delayMs ?? DOWNLOAD_DELAY_MS;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  let done = 0;
  for (const item of items) {
    if (opts.signal?.aborted) break;
    act(item);
    done++;
    opts.onProgress?.(done, items.length);
    if (done < items.length) await sleep(delay);
  }
  return done;
}
