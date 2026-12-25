import { describe, expect, it } from "vitest";
import { answerOf, failed } from "./answer";
import { createNamed } from "./named";

describe("createNamed", () => {
  it("keeps values by name, in the order they came", () => {
    const list = createNamed<number>("panel");
    list.add("b", 1, "x");
    list.add("a", 2, "x");
    expect([list.get("a"), list.get("c"), list.values()]).toEqual([2, undefined, [1, 2]]);
  });
  it("says who has a name already", () => {
    const list = createNamed<number>("panel");
    list.add("help", 1, 'feature "one"');
    expect(() => list.add("help", 2, 'feature "two"')).toThrow(
      'feature "two": the panel "help" is already registered by feature "one"',
    );
    expect(list.get("help")).toBe(1);
  });
});

describe("answers", () => {
  it("keep something, nothing and no answer apart", () => {
    expect(answerOf([1])).toEqual({ kind: "ok", items: [1] });
    expect(answerOf([])).toEqual({ kind: "none" });
    expect(failed("HTTP 500")).toEqual({ kind: "failed", reason: "HTTP 500" });
  });
});
