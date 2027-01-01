// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { pinsFeature } from "../src/fixtures/pinsFeature";
import type { LayerConfig } from "../src/index";
import { clickAt } from "./click";

const layer = (source: object) =>
  ({ id: "p", title: "P", source: { type: "pins", ...source } }) as never as LayerConfig;

describe("clickAt", () => {
  const pins = [{ at: [10, 20], value: 7 }];
  it("gives what the portal would get: something, nothing, or a failure", async () => {
    expect(await clickAt([pinsFeature()], layer({ pins }), [10, 20])).toEqual([
      { kind: "ok", items: [{ value: 7 }] },
    ]);
    expect(await clickAt([pinsFeature()], layer({ pins }), [50, 20])).toEqual([{ kind: "none" }]);
    expect(await clickAt([pinsFeature()], layer({ pins, broken: true }), [10, 20])).toEqual([
      { kind: "failed", reason: "the service did not answer (HTTP 503)" },
    ]);
  });
  it("asks only the providers that the layer is for", async () => {
    expect(await clickAt([pinsFeature()], layer({ type: "other" }), [10, 20])).toEqual([]);
  });
  it("fills in what a test says of the request", async () => {
    const min = { inst: { uid: "p", id: "p", opacity: 1, visible: true, extra: { min: "8" } } };
    expect(await clickAt([pinsFeature()], layer({ pins }), [10, 20], min)).toEqual([{ kind: "none" }]);
  });
});
