import { describe, expect, it } from "vitest";
import { createNoticeState } from "./noticeState";
import { openStorages, storageFor } from "./storage";
import { createTourState } from "./tourState";

function backing() {
  const items = new Map<string, string>();
  return {
    items,
    getItem: (k: string) => items.get(k) ?? null,
    setItem: (k: string, v: string) => void items.set(k, v),
    removeItem: (k: string) => void items.delete(k),
  };
}

describe("storageFor", () => {
  it("uses the plain names for a portal without an id, and prefixed ones for the others", () => {
    const b = backing();
    storageFor("", b).setItem("mp.cart", "first");
    const second = storageFor("second", b);
    expect(second.getItem("mp.cart")).toBeNull();
    second.setItem("mp.cart", "second");
    expect([...b.items]).toEqual([
      ["mp.cart", "first"],
      ["second:mp.cart", "second"],
    ]);
    expect(second.nameOf("mp.cart")).toBe("second:mp.cart");
    second.removeItem("mp.cart");
    expect([...b.items.keys()]).toEqual(["mp.cart"]);
  });
  it("is null for what the browser blocks", () => {
    const session = backing();
    const s = openStorages("a", {
      get localStorage(): Storage {
        throw new Error("blocked");
      },
      sessionStorage: session as unknown as Storage,
    });
    expect(s.local).toBeNull();
    s.session?.setItem("k", "v");
    expect(session.items.get("a:k")).toBe("v");
  });
});

describe("notices and tour", () => {
  it("remember across visits, and tell only their own listeners", () => {
    const b = backing();
    const mine = createNoticeState(storageFor("", b));
    const other = createNoticeState(storageFor("second", b));
    let told = 0;
    mine.subscribe(() => (told += 1));
    other.dismiss("n1");
    expect([told, mine.dismissed().has("n1")]).toEqual([0, false]);
    mine.dismiss("n2");
    expect(told).toBe(1);
    expect([...createNoticeState(storageFor("", b)).dismissed()]).toEqual(["n2"]);
  });
  it("work without storage until the page is left", () => {
    const notices = createNoticeState(null);
    notices.dismiss("n1");
    expect(notices.dismissed().has("n1")).toBe(true);
    const tour = createTourState(null);
    const heard: string[] = [];
    tour.onSeen(() => heard.push("seen"));
    const off = tour.onStart(() => heard.push("start"));
    tour.start();
    off();
    tour.start();
    tour.markSeen();
    expect([tour.seen(), heard]).toEqual([true, ["start", "seen"]]);
  });
});
