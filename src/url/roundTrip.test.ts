// What must hold for every link there can be, not only for the ones somebody thought of.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { makeInstance } from "../core/actions";
import { legacyIndex } from "../core/config";
import type { AppState, LayerInstance } from "../core/types";
import { nows, windows } from "../time/fixtures/windows";
import { clampWindow, dayWindow, endDay, lengthOf } from "../time/window";
import { decodeState, encodeState } from "./codec";
import { testConfig } from "./fixtures/testConfig";

const config = testConfig();
const legacy = legacyIndex(config);
const base: AppState = {
  view: { center: [0, 0], zoom: 3 },
  when: dayWindow("2020-01-01"),
  basemap: config.app.defaultBasemap,
  layers: [],
  selected: null,
};
const bare = (s: AppState) => ({
  ...s,
  selected: null,
  layers: s.layers.map(({ uid: _uid, ...rest }) => rest),
});

/** Set or left out; never there with the value undefined, which no link can say. */
const maybe = <K extends string, T>(key: K, value: fc.Arbitrary<T>) =>
  fc.option(value).map((v) => (v === null ? {} : { [key]: v }) as { [k in K]?: T });

const layers: fc.Arbitrary<Partial<LayerInstance> & { id: string }> = fc
  .tuple(
    fc.constantFrom("temp", "level", "slot", "span"),
    fc.integer({ min: 0, max: 100 }),
    fc.boolean(),
    maybe("when", windows),
    maybe("palette", fc.constantFrom("alg", "sst-fronts")),
    maybe(
      "range",
      fc
        .tuple(fc.integer({ min: 200, max: 270 }), fc.integer({ min: 320, max: 400 }))
        .map(([a, b]) => [a, b]),
    ),
    maybe("extra", fc.record({ note: fc.string({ minLength: 1, unit: "grapheme" }) })),
  )
  .map(([id, percent, visible, ...rest]) =>
    Object.assign({ id, opacity: percent / 100, visible }, ...(rest as object[])),
  );

const states: fc.Arbitrary<{ state: AppState; now: Date }> = fc
  .record({
    now: nows,
    when: windows,
    // As far as a link writes a place: six digits.
    lon: fc.integer({ min: -179_999, max: 179_999 }),
    lat: fc.integer({ min: -85_000, max: 85_000 }),
    zoom: fc.integer({ min: config.app.view.minZoom * 100, max: config.app.view.maxZoom * 100 }),
    basemap: fc.constantFrom(...config.app.basemaps.map((b) => b.id)),
    list: fc.array(layers, { minLength: 1, maxLength: 4 }),
  })
  .map(({ now, when, lon, lat, zoom, basemap, list }) => ({
    now,
    state: {
      view: { center: [lon / 1000, lat / 1000], zoom: zoom / 100 },
      when: clampWindow(when, now),
      basemap,
      layers: list.map(({ id, ...rest }) =>
        makeInstance(id, rest.when ? { ...rest, when: clampWindow(rest.when, now) } : rest),
      ),
      selected: null,
    },
  }));

describe("any state", () => {
  it("comes back from its link as it was", async () => {
    await fc.assert(
      fc.property(states, ({ state, now }) => {
        const link = encodeState(state, config);
        const back = decodeState(link, base, { config, legacy, now });
        expect(bare(back)).toEqual(bare(state));
        expect(encodeState(back, config)).toBe(link);
      }),
    );
  });
});

const SOME =
  "?d=2026-12-10T18:30Z,1440m&d2=2026-12-12&l=slot:d=2026-12-10T1830Z,90m&date=20261201&daysback=3&time=1830";

describe("any link", () => {
  /** Real links with some characters changed, and text that never was one. */
  const links = fc.oneof(
    fc.string({ unit: "binary" }).map((s) => `?d=${s}`),
    fc
      .tuple(fc.nat(SOME.length), fc.nat(6), fc.string({ maxLength: 4 }))
      .map(([at, cut, put]) => SOME.slice(0, at) + put + SOME.slice(at + cut)),
    fc
      .tuple(
        fc.constantFrom("d", "d2", "date", "daysback", "time", "l"),
        fc.oneof(fc.string(), fc.integer().map(String), fc.double().map(String)),
      )
      .map(([k, v]) => `?${k}=${k === "l" ? "slot:d=" : ""}${v}`),
  );
  it("opens on a window that can be shown, whatever is in it", async () => {
    await fc.assert(
      fc.property(links, nows, (link, now) => {
        const s = decodeState(link, { ...base, when: clampWindow(base.when, now) }, { config, legacy, now });
        for (const w of [s.when, ...s.layers.flatMap((l) => l.when ?? [])]) {
          expect(clampWindow(w, now)).toBe(w);
          expect(lengthOf(w)).toBeGreaterThan(0);
          expect(endDay(w)).toMatch(/^\d{4}-\d\d-\d\d$/);
        }
      }),
    );
  });
});
