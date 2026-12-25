// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import type { PopupConfig } from "../core/types";
import {
  arcgisQueryUrl,
  effectivePopup,
  fillTemplate,
  formatUtc,
  parseArcgisQuery,
  queryDistanceMetres,
  resolveCard,
  textOf,
} from "./featurePopup";
import { descriptionFields } from "./descriptionFields";

const f = (props: Record<string, unknown>, id: string | null = null) => ({ id, props });

describe("effectivePopup", () => {
  const drawn = { clickable: true };
  it("gives features we draw their name and description by default", () => {
    expect(effectivePopup({}, drawn)).toEqual({ title: ["{name}", "{@id}"], description: "html" });
    expect(effectivePopup({ popup: { description: false } }, drawn)?.description).toBe(false);
    expect(effectivePopup({ popup: { title: ["{x}"] } }, drawn)?.title).toEqual(["{x}"]);
  });
  it("shows nothing for other source types unless configured, and false turns it off", () => {
    expect(effectivePopup({}, {})).toBeNull();
    expect(effectivePopup({ popup: { title: ["{a}"] } }, {})).toEqual({ title: ["{a}"] });
    expect(effectivePopup({ popup: false }, drawn)).toBeNull();
  });
});

describe("textOf and fillTemplate", () => {
  it("treats blank strings, GIS nulls, arrays and objects as nothing; opens KML value objects", () => {
    for (const v of [undefined, null, "", "  ", "<Null>", [], {}]) expect(textOf(v)).toBeNull();
    expect(textOf(" a ")).toBe("a");
    expect(textOf(0)).toBe("0");
    expect(textOf({ value: 12, displayName: "x" })).toBe("12");
  });
  it("fills fields and the id, and is null when one is blank", () => {
    expect(fillTemplate("Station {name} ({@id})", f({ name: "A" }, "7"))).toBe("Station A (7)");
    expect(fillTemplate("Station {name}", f({ name: " " }))).toBeNull();
    expect(fillTemplate("{@id}", f({}))).toBeNull();
  });
  it("encodes values for URLs only", () => {
    expect(fillTemplate("https://x/{a}", f({ a: "a b/c" }), true)).toBe("https://x/a%20b%2Fc");
    expect(fillTemplate("{a}", f({ a: "a b" }))).toBe("a b");
    // a template that is one placeholder is a whole address already
    expect(fillTemplate("{a}", f({ a: "https://x.test/a?b=c" }), true)).toBe("https://x.test/a?b=c");
  });
});

describe("formatUtc", () => {
  it("writes UTC dates", () => {
    const ms = Date.UTC(2026, 11, 15, 14, 30);
    expect(formatUtc(ms)).toBe("Dec 15, 2026 14:30 UTC");
    expect(formatUtc(ms, { year: false })).toBe("Dec 15, 14:30 UTC");
    expect(formatUtc(ms, { time: false })).toBe("Dec 15, 2026");
  });
});

describe("resolveCard", () => {
  const popup: PopupConfig = {
    title: ["{GNIS_NAME}", "Unnamed ({feature_id})"],
    fields: [
      { field: "site_no", label: "USGS site" },
      { field: "da_sqkm", label: "Drainage area", units: "km²", format: "number" },
      { field: "cg_filedate", label: "Updated", format: "datetime" },
      { field: "obs", label: "Observed", split: "; " },
    ],
    links: [{ href: "https://waterdata.usgs.gov/monitoring-location/{site_no}/", label: "USGS site page" }],
    linksField: "links",
    skip: [{ field: "@id", equals: "time" }],
    live: { url: "https://x.test/iv?sites={site_no}", parser: "usgs-iv" },
  };
  it("picks the first non-blank title, formats fields, splits, links and live URL", () => {
    const c = resolveCard(
      popup,
      f(
        {
          GNIS_NAME: " ",
          feature_id: 9,
          site_no: "0507 8520",
          da_sqkm: 1234.567,
          cg_filedate: Date.UTC(2026, 11, 15, 14, 30),
          obs: "12/14/2026 2200 UTC; Wave Height: 12.5 ft",
          links: [
            { text: "Buoy page", href: "https://ndbc.test/b" },
            { text: "bad", href: "javascript:alert(1)" },
          ],
        },
        "5",
      ),
      "Layer",
      0,
    )!;
    expect(c.title).toBe("Unnamed (9)");
    expect(c.rows).toEqual([
      { label: "USGS site", value: "0507 8520" },
      { label: "Drainage area", value: "1,234.57", units: "km²" },
      { label: "Updated", value: "Dec 15, 2026 14:30 UTC" },
      { label: "Observed", value: "12/14/2026 2200 UTC" },
      { label: "Wave Height", value: "12.5 ft" },
    ]);
    expect(c.links).toEqual([
      { href: "https://waterdata.usgs.gov/monitoring-location/0507%208520/", label: "USGS site page" },
      { href: "https://ndbc.test/b", label: "Buoy page" },
    ]);
    expect(c.live?.url).toBe("https://x.test/iv?sites=0507%208520");
    expect(c.live?.maxAgeHours).toBe(72);
  });
  it("falls back to the layer name, and skips by id or field", () => {
    expect(resolveCard({}, f({}), "Layer", 0)?.title).toBe("Layer");
    expect(resolveCard(popup, f({}, "time"), "Layer", 0)).toBeNull();
    expect(resolveCard(popup, f({}, "t1"), "Layer", 0)).not.toBeNull();
  });
  it("keeps an html description for the sanitiser and a plain one as text", () => {
    const html = resolveCard({ description: "html" }, f({ description: "<b>x</b>" }), "L", 0)!;
    expect(html.description).toEqual({ mode: "html", raw: "<b>x</b>" });
    expect(resolveCard({ description: false }, f({ description: "x" }), "L", 0)!.description).toBeNull();
    expect(resolveCard({ description: "text" }, f({ description: "x" }), "L", 0)!.description?.mode).toBe(
      "text",
    );
  });
  it('turns an Esri table into rows with description "fields", honouring hide', () => {
    const html =
      "<html><body><table><tr><td><table><tr><td>NAME</td><td>Gulf</td></tr><tr><td>FID</td><td>3</td></tr>" +
      "<tr><td>Note</td><td>&lt;Null&gt;</td></tr></table></td></tr></table></body></html>";
    const c = resolveCard({ description: "fields", hide: ["FID"] }, f({ description: html }), "L", 0)!;
    expect(c.rows).toEqual([{ label: "NAME", value: "Gulf" }]);
    expect(c.description).toBeNull();
  });
});

describe("descriptionFields", () => {
  it("reads two-cell rows, skips header and blank rows and duplicates", () => {
    const rows = descriptionFields(
      "<table><tr><td colspan=2>Title</td></tr><tr><td>A</td><td> 1 </td></tr><tr><td>A</td><td>2</td></tr><tr><td>B</td><td> </td></tr></table>",
    );
    expect(rows).toEqual([{ label: "A", value: "1" }]);
    expect(descriptionFields("plain text")).toEqual([]);
  });
});

describe("ArcGIS query", () => {
  it("scales the tolerance to ground metres", () => {
    expect(queryDistanceMetres(1000, 0, 8)).toBe(8000);
    expect(queryDistanceMetres(1000, 60, 8)).toBe(4000);
    expect(queryDistanceMetres(NaN, 0, 8)).toBe(1);
  });
  it("builds a point-buffer query without geometry", () => {
    const u = new URL(arcgisQueryUrl("https://h.test/MapServer/", 6, [-76.5, 38.9], 900, 5));
    expect(u.pathname).toBe("/MapServer/6/query");
    expect(u.searchParams.get("geometry")).toBe("-76.5,38.9");
    expect(u.searchParams.get("distance")).toBe("900");
    expect(u.searchParams.get("returnGeometry")).toBe("true");
    expect(u.searchParams.get("outSR")).toBe("4326");
    // About one pixel at 611 m/px, in degrees.
    expect(
      Number(
        new URL(arcgisQueryUrl("https://h.test/M", 6, [0, 0], 9, 5, 611)).searchParams.get(
          "maxAllowableOffset",
        ),
      ),
    ).toBeCloseTo(0.00549, 5);
    expect(u.searchParams.get("outFields")).toBe("*");
    expect(u.searchParams.get("resultRecordCount")).toBe("5");
  });
  it("tells an answer without features from one that is no answer", () => {
    expect(parseArcgisQuery({ features: [] })).toEqual([]);
    expect(() => parseArcgisQuery({ error: { code: 400 } })).toThrow("400");
    expect(() => parseArcgisQuery({ error: { code: 499, message: "Token Required" } })).toThrow(
      "Token Required",
    );
    expect(() => parseArcgisQuery({})).toThrow("not a list");
    expect(() => parseArcgisQuery(null)).toThrow("not a list");
  });
  it("reads attributes and the object id", () => {
    expect(parseArcgisQuery({ features: [{ attributes: { OBJECTID: 3, id: "8575512" } }] })).toEqual([
      { id: "3", props: { OBJECTID: 3, id: "8575512" } },
    ]);
    expect(
      parseArcgisQuery({ features: [{ attributes: { OBJECTID: 3 }, geometry: { x: -70, y: 40 } }] })[0]
        ?.geometry,
    ).toEqual({ x: -70, y: 40 });
    const ring = [
      [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 0],
      ],
    ];
    expect(
      parseArcgisQuery({ features: [{ attributes: {}, geometry: { rings: ring } }] })[0]?.geometry,
    ).toEqual({ rings: ring });
    expect(
      parseArcgisQuery({ features: [{ attributes: {}, geometry: { paths: ring } }] })[0]?.geometry,
    ).toEqual({ paths: ring });
    expect(
      parseArcgisQuery({ features: [{ attributes: {}, geometry: { rings: "bad" } }] })[0],
    ).not.toHaveProperty("geometry");
  });
});
