import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { within } from "./request";

describe("within", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());
  const never = () => new Promise<never>(() => {});

  it("hands on what the work gives, and leaves no timer", async () => {
    await expect(within(1000, undefined, async () => 7)).resolves.toBe(7);
    await expect(within(1000, undefined, () => Promise.reject(new Error("HTTP 503")))).rejects.toThrow("503");
    expect(vi.getTimerCount()).toBe(0);
  });
  it("ends work that stays silent, and tells it to stop", async () => {
    let signal: AbortSignal | undefined;
    const result = within(1000, undefined, (s) => ((signal = s), never()));
    const seen = expect(result).rejects.toThrow("no answer within 1 s");
    await vi.advanceTimersByTimeAsync(1000);
    await seen;
    expect(signal?.aborted).toBe(true);
  });
  it("ends with the outer signal, for its reason", async () => {
    const outer = new AbortController();
    let signal: AbortSignal | undefined;
    const result = within(1000, outer.signal, (s) => ((signal = s), never()));
    const why = new Error("enough");
    outer.abort(why);
    await expect(result).rejects.toBe(why);
    expect(signal?.reason).toBe(why);
    expect(vi.getTimerCount()).toBe(0);
    const work = vi.fn(never);
    await expect(within(1000, outer.signal, work)).rejects.toBe(why);
    expect(work).not.toHaveBeenCalled();
  });
});
