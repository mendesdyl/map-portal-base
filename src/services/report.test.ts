import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createReporter } from "./report";

let written: string[];
beforeEach(() => {
  written = [];
  vi.spyOn(console, "error").mockImplementation(
    (...args: unknown[]) => void written.push(...args.map(String)),
  );
});
afterEach(() => vi.restoreAllMocks());
const report = createReporter((text) => text.replaceAll("secret", "[key]"));

it("writes one clean text with the error, its stack and what caused it", () => {
  const cause = new AggregateError([new TypeError("no secret here")], "both");
  report('panel "x"', new Error("HTTP 500 for ?k=secret", { cause }));
  expect(written).toHaveLength(1);
  expect(written[0]).toMatch(/^panel "x" broke: Error: HTTP 500 for \?k=\[key\]\n +at /);
  expect(written[0]).toContain("Caused by: AggregateError: both");
  expect(written[0]).toContain("One of them: TypeError: no [key] here");
  expect(written[0]).not.toContain("secret");
});

it("adds the text where the stack does not have it", () => {
  const e = new Error("why");
  e.stack = "start@https://x.test/a.js?k=secret:1:2";
  report("it", e);
  expect(written).toEqual(["it broke: Error: why\nstart@https://x.test/a.js?k=[key]:1:2"]);
});

it("copes with whatever is thrown", () => {
  const loop = new Error("round");
  loop.cause = loop;
  loop.stack = "";
  const hostile = {
    get message() {
      throw new Error("no");
    },
  };
  for (const e of [
    "a secret",
    undefined,
    null,
    404,
    { message: "plain secret" },
    loop,
    hostile,
    Object.create(null),
  ])
    report("it", e);
  expect(written.map((t) => t.replace("it broke: ", ""))).toEqual([
    "a [key]",
    "undefined",
    "null",
    "404",
    "Error: plain [key]",
    "Error: round\nCaused by: (the same again)",
    "an error that cannot be shown",
    "an error that cannot be shown",
  ]);
});
