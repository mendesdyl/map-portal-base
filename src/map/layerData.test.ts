import { describe, expect, it } from "vitest";
import { failed } from "../core/answer";
import { createLayerData } from "./layerData";

describe("createLayerData", () => {
  const small = [0, 0, 10, 10];
  const big = [-50, -50, 50, 50];

  it("answers at once when it knows, with the area that has the place", () => {
    const data = createLayerData();
    data.load(small).done();
    data.load([20, 20, 30, 30]).failed("down");
    expect(data.dataAt([5, 5])).toBeUndefined();
    expect(data.dataAt([25, 25])).toEqual(failed("down"));
    expect(data.dataAt([15, 15])).toBeInstanceOf(Promise);
  });

  it("a load can end without anybody knowing what there is", async () => {
    const data = createLayerData();
    const all = data.load();
    const answer = data.dataAt([5, 5]);
    all.unknown();
    expect(await answer).toEqual({ kind: "unknown" });
    expect(data.dataAt([5, 5])).toEqual({ kind: "unknown" });
    data.load().done();
    expect(data.dataAt([5, 5])).toBeUndefined();
  });

  it("what is there stays there while a larger area loads or fails", () => {
    const data = createLayerData();
    data.load(small).done();
    const more = data.load(big);
    expect(data.dataAt([5, 5])).toBeUndefined();
    more.failed("down");
    expect(data.dataAt([5, 5])).toBeUndefined();
    expect(data.dataAt([15, 15])).toEqual(failed("down"));
  });

  it("waits for a second try, and gives the last reason", async () => {
    const data = createLayerData();
    data.load(small).failed("first");
    const again = data.load(small);
    const answer = data.dataAt([5, 5]);
    expect(answer).toBeInstanceOf(Promise);
    again.failed("second");
    expect(await answer).toEqual(failed("second"));
  });

  it("a map that asks again and again for what fails does not make the list longer", () => {
    const data = createLayerData();
    let looked = 0;
    for (let times = 0; times < 100; times++) {
      const area = [0, 0, 10, 10];
      Object.defineProperty(area, 0, { get: () => (looked++, 0) });
      data.load(area).failed(`try ${times}`);
    }
    looked = 0;
    expect(data.dataAt([5, 5])).toEqual(failed("try 99"));
    expect(looked).toBe(1);
  });

  it("waits for an area on its way that has the place, where another one failed", async () => {
    const data = createLayerData();
    const beside = data.load([5, 5, 20, 20]);
    data.load(small).failed("down");
    const answer = data.dataAt([7, 7]);
    expect(answer).toBeInstanceOf(Promise);
    expect(data.dataAt([2, 2])).toEqual(failed("down"));
    beside.done();
    expect(await answer).toBeUndefined();
  });

  it("a load of everything takes the place of the one before", async () => {
    const data = createLayerData();
    const old = data.load();
    old.done();
    const next = data.load();
    const answer = data.dataAt([5, 5]);
    old.failed("called off"); // too late to matter
    next.done();
    expect(await answer).toBeUndefined();
  });
});
