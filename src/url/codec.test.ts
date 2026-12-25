import { describe, expect, it } from "vitest";
import { buildConfig, legacyIndex } from "../core/config";
import { makeInstance } from "../core/actions";
import type { AppConfig, AppState, LayerConfig } from "../core/types";
import {
  decodeLayer,
  decodeState,
  encodeLayer,
  encodeState,
  hasState,
  parseQuery,
  reconcileUids,
  type CodecContext,
} from "./codec";
import { json, testConfig } from "./fixtures/testConfig";
import { type UrlField, LAYER_FIELDS } from "./layerFields";

const config = testConfig();
const ctx: CodecContext = { config, legacy: legacyIndex(config), today: "2026-12-14" };
const base: AppState = {
  view: { center: [-68, 23], zoom: 3 },
  date: "2026-12-12",
  time: null,
  dateEnd: null,
  basemap: config.app.defaultBasemap,
  layers: [],
  selected: null,
};
const strip = (s: AppState) => ({
  ...s,
  selected: null,
  layers: s.layers.map(({ uid: _u, ...rest }) => rest),
});

describe("state round trip", () => {
  it("encodes view, date, time, range, basemap and layers compactly", () => {
    const s: AppState = {
      ...base,
      view: { center: [-70.123456, 35.4], zoom: 5.234 },
      date: "2026-12-10",
      time: "18:30",
      dateEnd: "2026-12-12",
      basemap: "esri-dark-gray",
      layers: [
        makeInstance("temp", { opacity: 0.8, palette: "alg", range: [271, 305] }),
        makeInstance("level", { visible: false, date: "2026-11-01" }),
      ],
    };
    const q = encodeState(s, config);
    expect(q).toBe(
      "?v=-70.1235,35.4,5.23&d=2026-12-10T18:30Z&d2=2026-12-12&bm=esri-dark-gray" +
        "&l=temp:o=80:p=alg:r=271,305&l=level:h=1:d=2026-11-01",
    );
    const back = decodeState(q, base, ctx);
    expect(back.view).toEqual({ center: [-70.1235, 35.4], zoom: 5.23 });
    expect(strip(back).layers).toEqual([
      { id: "temp", opacity: 0.8, visible: true, palette: "alg", range: [271, 305] },
      { id: "level", opacity: 1, visible: false, date: "2026-11-01" },
    ]);
    expect(back).toMatchObject({
      date: "2026-12-10",
      time: "18:30",
      dateEnd: "2026-12-12",
      basemap: "esri-dark-gray",
    });
    expect(back.selected).toBe(back.layers[1]!.uid);
  });

  it("omits style values equal to the layer's config defaults", () => {
    const cfg = config.layers.get("temp")!;
    const inst = makeInstance(cfg.id, {
      palette: cfg.style!.palette,
      range: [cfg.style!.min, cfg.style!.max],
      scale: cfg.style!.scale,
    });
    expect(encodeLayer(inst, config)).toBe("temp");
  });

  it("round-trips every layer in the config with no per-layer code", () => {
    for (const id of config.layers.keys()) {
      const inst = makeInstance(id, { opacity: 0.5 });
      const back = decodeLayer(encodeLayer(inst, config), ctx);
      expect(back, id).toMatchObject({ id, opacity: 0.5 });
    }
    expect(config.layers.size).toBeGreaterThanOrEqual(12);
  });

  it("makes a layer added to config addressable with no code change", () => {
    const app = json("app.json") as AppConfig;
    const added: LayerConfig = {
      id: "brand-new-layer",
      title: "New",
      group: "sst",
      kind: "data",
      status: "active",
      source: { type: "arcgis-featureserver", url: "x.json" },
    };
    const cfg = buildConfig(app, [...config.layers.values(), added], [], []);
    const s = decodeState("?l=brand-new-layer:o=25", base, { ...ctx, config: cfg });
    expect(strip(s).layers).toEqual([{ id: "brand-new-layer", opacity: 0.25, visible: true }]);
    expect(encodeState(s, cfg)).toContain("&l=brand-new-layer:o=25");
  });

  it("keeps fields it doesn't understand, so newer links survive older builds", () => {
    const inst = decodeLayer("level:o=50:zz=hello%3Aworld:flag", ctx)!;
    expect(inst.extra).toEqual({ zz: "hello:world", flag: "" });
    expect(encodeLayer(inst, config)).toBe("level:o=50:zz=hello%3Aworld:flag");
  });

  it("takes a portal's own fields, and leaves them alone in a portal without them", () => {
    const q: UrlField = {
      key: "q",
      encode: (i) => i.extra?.q,
      decode: (v) => ({ extra: { q: v.toUpperCase() } }),
    };
    const fields = [...LAYER_FIELDS, q];
    const inst = decodeLayer("level:q=abc:zz=1", { ...ctx, fields })!;
    expect(inst.extra).toEqual({ q: "ABC", zz: "1" });
    expect(encodeLayer(inst, config, fields)).toBe("level:q=ABC:zz=1");
    expect(decodeLayer("level:q=abc", ctx)!.extra).toEqual({ q: "abc" });
  });

  it("x= round-trips outside-the-range and is omitted at the config default", () => {
    const inst = makeInstance("temp", { outside: { below: "transparent", above: "extend" } });
    const enc = encodeLayer(inst, config);
    expect(enc).toBe("temp:x=te");
    expect(decodeLayer(enc, ctx)!.outside).toEqual({ below: "transparent", above: "extend" });
    const dflt = makeInstance("temp", { outside: { below: "default", above: "default" } });
    expect(encodeLayer(dflt, config)).toBe("temp");
    expect(encodeLayer(makeInstance("temp"), config)).toBe("temp");
  });

  it("x= with a config default: other settings are written, the default is omitted", () => {
    const layer = config.layers.get("temp")!;
    const withDefault = { ...layer, style: { ...layer.style!, outside: { above: "extend" as const } } };
    const cfg2 = buildConfig(
      config.app,
      [...config.layers.values()].map((l) => (l.id === layer.id ? withDefault : l)),
      [],
      [],
    );
    const same = makeInstance(layer.id, { outside: { below: "default", above: "extend" } });
    expect(encodeLayer(same, cfg2)).toBe(layer.id);
    const other = makeInstance(layer.id, { outside: { below: "default", above: "default" } });
    expect(encodeLayer(other, cfg2)).toBe(`${layer.id}:x=dd`);
  });

  it("c= round-trips the crop window next to r=", () => {
    const inst = makeInstance("temp", { range: [271, 310], crop: [290, 300] });
    const enc = encodeLayer(inst, config);
    expect(enc).toBe("temp:c=290,300");
    expect(decodeLayer(enc, ctx)!.crop).toEqual([290, 300]);
    const wide = makeInstance("temp", { range: [260, 320], crop: [290.5, 300] });
    const enc2 = encodeLayer(wide, config);
    expect(enc2).toBe("temp:r=260,320:c=290.5,300");
    const back = decodeLayer(enc2, ctx)!;
    expect(back.range).toEqual([260, 320]);
    expect(back.crop).toEqual([290.5, 300]);
  });

  it("c= is clamped into the colour range, and dropped when empty, whole or invalid", () => {
    // config range is 271..310
    expect(decodeLayer("temp:c=260,300", ctx)!.crop).toEqual([271, 300]);
    expect(decodeLayer("temp:r=280,290:c=260,300", ctx)!.crop).toBeUndefined();
    expect(decodeLayer("temp:c=320,330", ctx)!.crop).toBeUndefined();
    expect(decodeLayer("temp:c=300,290", ctx)!.crop).toBeUndefined();
    expect(decodeLayer("temp:c=abc", ctx)!.crop).toBeUndefined();
    expect(decodeLayer("temp:c=271,310", ctx)!.crop).toBeUndefined();
  });

  it("legacy permalinks and an invalid x= are unaffected", () => {
    const inst = decodeLayer("level:o=50:x=zz", ctx)!;
    expect(inst.outside).toBeUndefined();
    expect(inst.opacity).toBe(0.5);
    const s = decodeState("?layer1=temp&lat=30&lon=-70&z=4", base, ctx);
    expect(s.layers.every((l) => l.outside === undefined)).toBe(true);
  });

  it("escapes ':' and '&' inside values", () => {
    const inst = makeInstance("level", { extra: { note: "a:b&c" } });
    const enc = encodeLayer(inst, config);
    expect(enc).toBe("level:note=a%3Ab%26c");
    expect(decodeLayer(enc, ctx)!.extra).toEqual({ note: "a:b&c" });
  });
});

describe("decoding is forgiving", () => {
  it("ignores unknown layer ids and invalid field values", () => {
    const s = decodeState("?l=nope&l=level:o=abc:r=5,1:p=bad%20name:d=2026-02-30", base, ctx);
    expect(strip(s).layers).toEqual([{ id: "level", opacity: 1, visible: true }]);
  });
  it("clamps future dates, bad range ends and wild views", () => {
    const s = decodeState("?d=2030-01-01&d2=2020-01-01&v=400,95,99", base, ctx);
    expect(s.date).toBe("2026-12-14");
    expect(s.dateEnd).toBeNull();
    expect(s.view).toEqual({ center: [40, 85], zoom: config.app.view.maxZoom });
  });
  it("clamps future dates from d=, legacy date=, d2= and pinned layer dates to today", () => {
    expect(decodeState("?d=2026-12-15", base, ctx).date).toBe("2026-12-14");
    expect(decodeState("?layer1=level&date=20270101", base, ctx).date).toBe("2026-12-14");
    const r = decodeState("?d=2026-12-01&d2=2026-12-30", base, ctx);
    expect(r.dateEnd).toBe("2026-12-14");
    expect(decodeState("?l=level:d=2027-05-05", base, ctx).layers[0]?.date).toBe("2026-12-14");
  });
  it("caps a time of day later than now when today is selected", () => {
    const c = { ...ctx, nowTime: "09:30" };
    expect(decodeState("?d=2026-12-14T18:00Z", base, c).time).toBe("09:30");
    expect(decodeState("?d=2026-12-20T18:00Z", base, c)).toMatchObject({ date: "2026-12-14", time: "09:30" });
    expect(decodeState("?d=2026-12-13T18:00Z", base, c).time).toBe("18:00");
  });
  it("falls back to base layers when the URL names none", () => {
    const withLayer = { ...base, layers: [makeInstance("level")] };
    expect(decodeState("?d=2026-12-01", withLayer, ctx).layers).toBe(withLayer.layers);
    expect(decodeState("?l=", withLayer, ctx).layers).toEqual([]);
  });
  it("derives a view from a bbox", () => {
    const s = decodeState("?bbox=-80,30,-60,45", base, ctx);
    expect(s.view.center[0]).toBeCloseTo(-70);
    expect(s.view.center[1]).toBeGreaterThan(37.5);
    expect(s.view.zoom).toBeGreaterThan(5);
  });
  it("detects whether a query carries state", () => {
    expect(hasState("")).toBe(false);
    expect(hasState("?utm_source=x")).toBe(false);
    expect(hasState("?l=level")).toBe(true);
    expect(hasState("?layer1=LEVELc")).toBe(true);
  });
  it("parses raw pairs without decoding separators", () => {
    expect(parseQuery("?a=1&l=x:n=a%3Ab&flag")).toEqual([
      ["a", "1"],
      ["l", "x:n=a%3Ab"],
      ["flag", ""],
    ]);
  });
});

describe("permalinks of an older portal", () => {
  it("maps legacy ids, lat/lon/z and YYYYMMDD dates, keeping every layer in order", () => {
    // The old portal sorted the params and skipped the first layer; we keep all of them.
    const s = decodeState("?layer2=LEVELc&layer1=tempOld&lat=40.5&lon=-70.25&z=6&date=20261201", base, ctx);
    expect(s.layers.map((l) => l.id)).toEqual(["level", "temp"]);
    expect(s.view).toEqual({ center: [-70.25, 40.5], zoom: 6 });
    expect(s.date).toBe("2026-12-01");
  });
  it("uses that portal's defaults for a missing lat/lon/z", () => {
    expect(decodeState("?layer=LEVELc&z=4", base, ctx).view).toEqual({ center: [-68, 35], zoom: 4 });
  });
  it("supports daysback and time", () => {
    const s = decodeState("?layer=LEVELc&daysback=5&time=1830", base, ctx);
    expect(s.date).toBe("2026-12-09");
    expect(s.time).toBe("18:30");
  });
  it("lets modern keys win over legacy ones", () => {
    const s = decodeState("?layer=LEVELc&lat=1&lon=2&z=3&v=10,20,4", base, ctx);
    expect(s.view).toEqual({ center: [10, 20], zoom: 4 });
  });
  it("accepts legacy ids in modern l= values too", () => {
    expect(decodeState("?l=LEVELc:o=50", base, ctx).layers[0]).toMatchObject({ id: "level", opacity: 0.5 });
  });
});

describe("reconcileUids", () => {
  it("reuses uids for surviving layers so the map updates in place", () => {
    const a = makeInstance("level");
    const b = makeInstance("temp");
    const pinned = makeInstance("level", { date: "2026-12-01" });
    const next = [
      makeInstance("temp", { opacity: 0.5 }),
      makeInstance("level", { date: "2026-12-01" }),
      makeInstance("level"),
    ];
    const r = reconcileUids([a, b, pinned], next);
    expect(r.map((l) => l.uid)).toEqual([b.uid, pinned.uid, a.uid]);
    expect(r[0]!.opacity).toBe(0.5);
  });
});

describe("hasDate", () => {
  it("is true for d= and legacy date keys only", async () => {
    const { hasDate } = await import("./codec");
    expect(hasDate("?d=2026-12-01")).toBe(true);
    expect(hasDate("?date=20261201")).toBe(true);
    expect(hasDate("?daysback=3")).toBe(true);
    expect(hasDate("?v=1,2,3&l=level")).toBe(false);
    expect(hasDate("")).toBe(false);
  });
});
