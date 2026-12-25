import { describe, expect, it, vi } from "vitest";
import { runAll } from "./cleanup";

describe("runAll", () => {
  it("runs every step, and throws what went wrong together", () => {
    const last = vi.fn();
    const boom = (text: string) => () => {
      throw new Error(text);
    };
    const nested = () => runAll([boom("two"), boom("three")]);
    let error: unknown;
    try {
      runAll([boom("one"), nested, last]);
    } catch (e) {
      error = e;
    }
    expect(last).toHaveBeenCalledOnce();
    expect(error).toBeInstanceOf(AggregateError);
    expect((error as AggregateError).errors.map((e: Error) => e.message)).toEqual(["one", "two", "three"]);
    expect((error as AggregateError).message).toContain("one; two; three");
  });
  it("throws nothing when all went well", () => {
    expect(() => runAll([vi.fn(), vi.fn()])).not.toThrow();
  });
});
