import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createTurns, GAP_MS, mayPass, retryAfter } from "./turns";

const NOW = Date.parse("2026-12-10T12:00:00Z");
beforeEach(() => vi.useFakeTimers({ now: NOW }));
afterEach(() => vi.useRealTimers());

const A = "https://a.test/one/query?x=1";
const A2 = "https://a.test/two/query";
const B = "https://b.test/one";

describe("createTurns", () => {
  it("gives the layers of one server turns, one after the other, and leaves other servers out of it", () => {
    const turns = createTurns();
    const at = [turns.next(A, 1000), turns.next(A2, 1000), turns.next(A, 1000)].map((t) => t - NOW);
    expect(at).toEqual([1000, 1000 + GAP_MS, 1000 + 2 * GAP_MS]);
    expect(turns.next(B, 1000) - NOW).toBe(1000);
    expect(turns.next(A, 60_000) - NOW, "the pause counts when it is longer than the line").toBe(60_000);
  });

  it("keeps to the time that a server asked for, and to the longest of them", () => {
    const turns = createTurns();
    expect(turns.heldUntil(A)).toBeLessThanOrEqual(NOW);
    turns.hold(A, 30_000);
    turns.hold(A2, 5000);
    expect(turns.heldUntil(A2) - NOW).toBe(30_000);
    expect(turns.next(A, 1000) - NOW).toBe(30_000);
    expect(turns.heldUntil(B)).toBeLessThanOrEqual(NOW);
    turns.hold(B, Number.MAX_VALUE);
    expect(turns.heldUntil(B) - NOW, "a timer takes no more than 24 days").toBe(24 * 3_600_000);
  });
});

describe("retryAfter", () => {
  it.each([
    ["120", 120_000],
    ["Thu, 10 Dec 2026 12:00:30 GMT", 30_000],
    ["Thu, 10 Dec 2026 11:00:00 GMT", 0],
    ["0", 0],
    ["soon", 0],
    [null, 0],
  ])("%s", (said, ms) => {
    expect(retryAfter(new Headers(said === null ? {} : { "retry-after": said }))).toBe(ms);
  });
});

it("asks again only where that can help", () => {
  expect([undefined, 500, 503, 429, 408].map(mayPass)).toEqual([true, true, true, true, true]);
  expect([400, 401, 403, 404].map(mayPass)).toEqual([false, false, false, false]);
});
