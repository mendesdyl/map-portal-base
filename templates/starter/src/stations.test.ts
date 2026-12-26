import { afterEach, expect, it, vi } from "vitest";
import type { LayerConfig, LonLat } from "map-portal-base";
import { clickAt } from "map-portal-base/testing";
import { stations } from "./stations";

const layer = {
  id: "air",
  title: "Air",
  source: { type: "stations", url: "/data/air.json", color: "#ff0000" },
} as unknown as LayerConfig;
const HERE: LonLat = [10, 20];

const serve = (body: unknown, status = 200) =>
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json(body, { status })),
  );
afterEach(() => vi.unstubAllGlobals());

it("answers a click with the nearest station", async () => {
  serve({
    stations: [
      { at: [10.1, 20], value: 1 },
      { at: [10.01, 20], value: 2 },
    ],
  });
  expect(await clickAt([stations()], layer, HERE)).toEqual([{ kind: "ok", items: [{ value: 2 }] }]);
});

it("says that there is none only when the file came", async () => {
  serve({ stations: [{ at: [50, 20], value: 1 }] });
  expect(await clickAt([stations()], layer, HERE)).toEqual([{ kind: "none" }]);
  serve({}, 503);
  expect(await clickAt([stations()], layer, HERE)).toEqual([
    { kind: "failed", reason: "the service did not answer (HTTP 503)" },
  ]);
});
