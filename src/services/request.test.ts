import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fetchWithin, within } from "./request";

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
    const seen = expect(result).rejects.toThrow("nothing within 1 s");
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

describe("fetchWithin", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
  let signal: AbortSignal;
  const answers = (res: Response | Promise<Response>) =>
    vi.stubGlobal(
      "fetch",
      (_url: string, init: RequestInit) => ((signal = init.signal!), Promise.resolve(res)),
    );
  /** Sends a byte whenever the test says so. */
  const sender = () => {
    let body!: ReadableStreamDefaultController<Uint8Array>;
    const stream = new ReadableStream<Uint8Array>({ start: (c) => void (body = c) });
    return {
      res: new Response(stream),
      send: (n: number) => body.enqueue(Uint8Array.of(n)),
      end: () => body.close(),
    };
  };
  const url = "https://data.test/x";

  it("gives the answer whole, and leaves no timer", async () => {
    const { res, send, end } = sender();
    answers(res);
    const got = fetchWithin(1000, url).then((r) => r.bytes());
    [1, 2, 3].forEach(send);
    end();
    expect([...(await got)]).toEqual([1, 2, 3]);
    expect(vi.getTimerCount()).toBe(0);
    answers(new Response(null, { status: 204 }));
    expect(await (await fetchWithin(1000, url)).bytes()).toHaveLength(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("waits as long as something keeps coming", async () => {
    const { res, send, end } = sender();
    answers(res);
    const got = fetchWithin(1000, url).then((r) => r.bytes());
    for (let i = 0; i < 10; i++) {
      await vi.advanceTimersByTimeAsync(900);
      send(i);
    }
    end();
    expect(await got).toHaveLength(10);
  });

  it("ends one that never answers, and one that stops half way", async () => {
    answers(new Promise<Response>(() => {}));
    const never = expect(fetchWithin(1000, url)).rejects.toThrow("nothing within 1 s");
    await vi.advanceTimersByTimeAsync(1000);
    await never;
    expect(signal.aborted).toBe(true);

    const { res, send } = sender();
    answers(res);
    const half = expect(fetchWithin(1000, url).then((r) => r.bytes())).rejects.toThrow("nothing within 1 s");
    send(1);
    await vi.advanceTimersByTimeAsync(1000);
    await half;
    expect(signal.aborted).toBe(true);
  });

  it("does not wait for what comes with an error, and ends with the outer signal", async () => {
    answers(new Response(sender().res.body, { status: 500 }));
    const { res } = await fetchWithin(1000, url);
    expect(res.status).toBe(500);
    expect(vi.getTimerCount()).toBe(0);

    const outer = new AbortController();
    answers(sender().res);
    const got = expect(fetchWithin(1000, url, outer.signal).then((r) => r.bytes())).rejects.toThrow("enough");
    await vi.advanceTimersByTimeAsync(10);
    outer.abort(new Error("enough"));
    await got;
    expect(vi.getTimerCount()).toBe(0);
  });
});
