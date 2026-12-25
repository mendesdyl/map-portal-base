import { describe, expect, it } from "vitest";
import { legacyIndex } from "../core/config";
import { addLayer, cloneAt, moveLayer } from "../core/actions";
import type { AppState } from "../core/types";
import { dayWindow, whenText } from "../time/window";
import { decodeState, encodeState, type CodecContext } from "./codec";
import { testConfig } from "./fixtures/testConfig";

const config = testConfig();
const ctx: CodecContext = { config, legacy: legacyIndex(config), now: new Date("2026-12-14T12:00:00Z") };
const lookup = (id: string) => config.layers.get(id);
const base: AppState = {
  view: { center: [-68, 23], zoom: 3 },
  when: dayWindow("2026-12-12"),
  basemap: config.app.defaultBasemap,
  layers: [],
  selected: null,
};
const shape = (s: AppState) => s.layers.map((l) => `${l.id}@${l.when ? whenText(l.when) : "live"}`);

describe("study layers in the URL", () => {
  it("round-trips pinned clones of one product and their order", () => {
    let s = addLayer(base, lookup, "temp");
    s = cloneAt(s, s.layers[0]!.uid, dayWindow("2026-12-01"));
    s = cloneAt(s, s.layers[0]!.uid, dayWindow("2026-11-01"));
    s = moveLayer(s, s.layers[2]!.uid, 0);
    const q = encodeState(s, config);
    expect(q).toContain("d=2026-11-01");
    const back = decodeState(q, base, ctx);
    expect(shape(back)).toEqual(shape(s));
    expect(shape(back)).toEqual(["temp@2026-11-01", "temp@live", "temp@2026-12-01"]);
  });

  it("clone keeps style and does not duplicate the same pinned window", () => {
    let s = addLayer(base, lookup, "temp", { opacity: 0.5, palette: "alg" });
    s = cloneAt(s, s.layers[0]!.uid, dayWindow("2026-12-01"));
    expect(s.layers[1]).toMatchObject({ opacity: 0.5, palette: "alg", when: dayWindow("2026-12-01") });
    const again = cloneAt(s, s.layers[0]!.uid, dayWindow("2026-12-01"));
    expect(again.layers).toHaveLength(2);
    expect(again.selected).toBe(s.layers[1]!.uid);
  });
});
