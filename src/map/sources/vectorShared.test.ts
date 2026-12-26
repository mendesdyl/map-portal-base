// @vitest-environment happy-dom
import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { kmlText, parseGeoJson, parseKml } from "./vectorParse";
import { applySymbol, looksLikeHtml, symbolStyle } from "./vectorShared";

const KML = `<?xml version="1.0"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document>
<Placemark><name>a</name><Point><coordinates>-70,40,0</coordinates></Point></Placemark>
<Placemark><name>b</name><Polygon><outerBoundaryIs><LinearRing><coordinates>-70,40 -69,40 -69,41 -70,40</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark>
</Document></kml>`;

describe("vectorShared", () => {
  it("reads plain KML bytes", () => {
    expect(kmlText(strToU8(KML))).toContain("<Placemark>");
  });
  it("unzips a KMZ whose entry is not called doc.kml", () => {
    const kmz = zipSync({ "20261212_jason3.kml": strToU8(KML), "icons/x.png": new Uint8Array([1, 2]) });
    expect(kmlText(kmz)).toBe(KML);
  });
  it("prefers doc.kml and rejects a zip with no kml", () => {
    expect(kmlText(zipSync({ "other.kml": strToU8("<x/>"), "doc.kml": strToU8(KML) }))).toBe(KML);
    expect(() => kmlText(zipSync({ "a.txt": strToU8("x") }))).toThrow(/no \.kml/);
  });
  it("parses KML into Web Mercator features", () => {
    const f = parseKml(KML).features;
    expect(f).toHaveLength(2);
    const [x, y] = (f[0]!.getGeometry() as import("ol/geom/Point").default).getCoordinates();
    expect(x).toBeCloseTo(-7792364, -2);
    expect(y).toBeCloseTo(4865942, -2);
  });
  it("parses GeoJSON", () => {
    const f = parseGeoJson(
      '{"type":"FeatureCollection","features":[{"type":"Feature","properties":{},"geometry":{"type":"Point","coordinates":[0,0]}}]}',
    );
    expect(f).toHaveLength(1);
  });
  it("refuses an HTML page served in place of a file", () => {
    expect(looksLikeHtml("<!DOCTYPE html><html>")).toBe(true);
    expect(() => parseKml("<!doctype html><html></html>")).toThrow();
    expect(() => parseGeoJson("<html></html>")).toThrow();
  });
  it("builds a style from config and strips file styles only when a symbol is given", () => {
    expect(symbolStyle(undefined)).toBeUndefined();
    expect(symbolStyle({ stroke: "#f00", strokeWidth: 3 })?.getStroke()?.getWidth()).toBe(3);
    const f = parseKml(KML).features;
    f[0]!.setStyle(symbolStyle({ stroke: "#00f" })!);
    applySymbol(f, undefined);
    expect(f[0]!.getStyle()).not.toBeNull();
    applySymbol(f, { stroke: "#f00" });
    expect(f[0]!.getStyle()).toBeNull();
  });
});
