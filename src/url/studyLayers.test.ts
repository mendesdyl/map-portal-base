import { describe, expect, it } from "vitest";
import { legacyIndex } from "../core/config";
import { addLayer, cloneAtDate, moveLayer } from "../core/actions";
import type { AppState } from "../core/types";
import { decodeState, encodeState, type CodecContext } from "./codec";
import { testConfig } from "./fixtures/testConfig";

const config = testConfig();
const ctx: CodecContext = { config, legacy: legacyIndex(config), today: "2026-12-14" };
const lookup = (id: string) => config.layers.get(id);
const base: AppState = {
  view: { center: [-68, 23], zoom: 3 },
  date: "2026-12-12",
  time: null,
  dateEnd: null,
  basemap: config.app.defaultBasemap,
  layers: [],
  selected: null,
};
const shape = (s: AppState) => s.layers.map((l) => `${l.id}@${l.date ?? "live"}`);

describe("study layers in the URL", () => {
  it("round-trips pinned clones of one product and their order", () => {
    let s = addLayer(base, lookup, "temp");
    s = cloneAtDate(s, s.layers[0]!.uid, "2026-12-01");
    s = cloneAtDate(s, s.layers[0]!.uid, "2026-11-01");
    s = moveLayer(s, s.layers[2]!.uid, 0);
    const q = encodeState(s, config);
    expect(q).toContain("d=2026-11-01");
    const back = decodeState(q, base, ctx);
    expect(shape(back)).toEqual(shape(s));
    expect(shape(back)).toEqual(["temp@2026-11-01", "temp@live", "temp@2026-12-01"]);
  });

  it("clone keeps style and does not duplicate the same pinned date", () => {
    let s = addLayer(base, lookup, "temp", { opacity: 0.5, palette: "alg" });
    s = cloneAtDate(s, s.layers[0]!.uid, "2026-12-01");
    expect(s.layers[1]).toMatchObject({ opacity: 0.5, palette: "alg", date: "2026-12-01" });
    const again = cloneAtDate(s, s.layers[0]!.uid, "2026-12-01");
    expect(again.layers).toHaveLength(2);
    expect(again.selected).toBe(s.layers[1]!.uid);
  });
});
