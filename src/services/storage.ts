// The browser's storage as one portal sees it. A portal with an id keeps its entries under that id, so the
// cart, the keys and the dismissed notices of two portals on one page never mix. A portal without an id uses
// the plain names ("mp.cart"). Null when the browser blocks storage.

export interface PortalStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  /** What `key` is called in the browser, to recognise it in a `storage` event. */
  nameOf(key: string): string;
}

export interface PortalStorages {
  /** Kept between visits. */
  local: PortalStorage | null;
  /** Kept until the tab closes. */
  session: PortalStorage | null;
}

type Backing = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export function storageFor(id: string, backing: Backing): PortalStorage {
  const nameOf = (key: string) => (id ? `${id}:${key}` : key);
  return {
    getItem: (key) => backing.getItem(nameOf(key)),
    setItem: (key, value) => backing.setItem(nameOf(key), value),
    removeItem: (key) => backing.removeItem(nameOf(key)),
    nameOf,
  };
}

export function openStorages(
  id: string,
  win: Pick<Window, "localStorage" | "sessionStorage"> = window,
): PortalStorages {
  const open = (get: () => Backing): PortalStorage | null => {
    try {
      return storageFor(id, get()); // reading the property throws when storage is blocked
    } catch {
      return null;
    }
  };
  return { local: open(() => win.localStorage), session: open(() => win.sessionStorage) };
}
