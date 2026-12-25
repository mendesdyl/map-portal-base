import { describe, expect, it, vi } from "vitest";
import {
  createCart,
  itemLabel,
  runSequential,
  scriptName,
  uniqueNames,
  urlList,
  wgetScript,
  type CartItem,
} from "./cart";

function fakeStorage() {
  const m = new Map<string, string>();
  return {
    m,
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
  };
}
const item = (n: number, filename = `f${n}.nc`): CartItem => ({
  url: `https://example.test/${n}?a=1&b=2`,
  filename,
  label: `Item ${n}`,
  method: "file",
});

describe("cart store", () => {
  it("adds, ignores duplicates, removes and clears, notifying subscribers", () => {
    const cart = createCart(fakeStorage());
    const seen: number[] = [];
    cart.subscribe((l) => seen.push(l.length));
    expect(cart.add(item(1))).toBe(true);
    expect(cart.add(item(1))).toBe(false);
    cart.add(item(2));
    cart.remove(item(1).url);
    expect(cart.list().map((i) => i.label)).toEqual(["Item 2"]);
    cart.clear();
    expect(seen).toEqual([1, 2, 1, 0]);
    expect(cart.list()).toEqual([]);
  });
  it("persists in storage and reloads it (sessionStorage in the app)", () => {
    const st = fakeStorage();
    createCart(st).add(item(1));
    expect(createCart(st).list()).toEqual([item(1)]);
    createCart(st).clear();
    expect(st.m.size).toBe(0);
  });
  it("survives corrupt or unavailable storage", () => {
    const st = fakeStorage();
    st.m.set("cw.cart", "{not json");
    expect(createCart(st).list()).toEqual([]);
    st.m.set("cw.cart", JSON.stringify([{ url: 1 }, item(3)]));
    expect(createCart(st).list()).toEqual([item(3)]);
    const cart = createCart(null);
    cart.add(item(1));
    expect(cart.list()).toHaveLength(1);
    const full = {
      ...fakeStorage(),
      setItem: () => {
        throw new Error("quota");
      },
    };
    const c2 = createCart(full);
    expect(c2.add(item(1))).toBe(true);
    expect(c2.list()).toHaveLength(1);
  });
});

describe("exports", () => {
  it("lists one URL per line", () => {
    expect(urlList([item(1), item(2)])).toBe(
      "https://example.test/1?a=1&b=2\nhttps://example.test/2?a=1&b=2\n",
    );
    expect(urlList([])).toBe("");
  });
  it("makes file names unique", () => {
    expect(uniqueNames([item(1, "x.nc"), item(2, "x.nc"), item(3, "x.nc"), item(4, "y")])).toEqual([
      "x.nc",
      "x_2.nc",
      "x_3.nc",
      "y",
    ]);
  });
  it("writes a wget script with quoted URLs and names", () => {
    const tricky = { ...item(2, "it's.nc"), url: "https://example.test/it's?x=1&y=2" };
    const script = wgetScript([item(1), tricky], "My\nPortal");
    expect(script.startsWith("#!/bin/sh\n# My Portal download list: 2 items\n")).toBe(true);
    expect(script).toContain("wget -c -O 'f1.nc' 'https://example.test/1?a=1&b=2'");
    expect(script).toContain(`wget -c -O 'it'\\''s.nc' 'https://example.test/it'\\''s?x=1&y=2'`);
  });
  it("names the script after the site", () => {
    expect(scriptName("My Portal (test)")).toBe("My_Portal_test_wget_list.sh");
    expect(scriptName("…")).toBe("portal_wget_list.sh");
  });
});

describe("runSequential", () => {
  it("acts in order, pausing 300 ms between items but not after the last", async () => {
    const order: string[] = [];
    const sleep = vi.fn(() => Promise.resolve());
    const progress: [number, number][] = [];
    const n = await runSequential([item(1), item(2), item(3)], (i) => order.push(i.label), {
      sleep,
      onProgress: (d, t) => progress.push([d, t]),
    });
    expect(n).toBe(3);
    expect(order).toEqual(["Item 1", "Item 2", "Item 3"]);
    expect(sleep.mock.calls).toEqual([[300], [300]]);
    expect(progress).toEqual([
      [1, 3],
      [2, 3],
      [3, 3],
    ]);
  });
  it("stops when aborted", async () => {
    const signal = { aborted: false };
    const seen: string[] = [];
    const n = await runSequential(
      [item(1), item(2), item(3)],
      (i) => {
        seen.push(i.label);
        signal.aborted = true;
      },
      { sleep: () => Promise.resolve(), signal },
    );
    expect(n).toBe(1);
    expect(seen).toEqual(["Item 1"]);
  });
});

describe("itemLabel", () => {
  it("joins the stored title and detail, and falls back to the label for older items", () => {
    expect(itemLabel({ ...item(1), title: "Sea Level Anomaly (NRT)", detail: "2026-12-12, full file" })).toBe(
      "Sea Level Anomaly (NRT), 2026-12-12, full file",
    );
    expect(itemLabel({ ...item(1), label: "SLAc, 2026-12-12, full file" })).toBe(
      "SLAc, 2026-12-12, full file",
    );
    expect(itemLabel({ ...item(1), title: "Only a title" })).toBe("Item 1");
  });
  it("keeps items without a title through the storage round trip", () => {
    const st = fakeStorage();
    st.setItem("k", JSON.stringify([item(1), { ...item(2), title: "T", detail: "d" }]));
    expect(createCart(st, "k").list().map(itemLabel)).toEqual(["Item 1", "T, d"]);
  });
});
