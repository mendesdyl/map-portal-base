// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { strToU8, zipSync } from "fflate";
import { kmlText, parseGeoJson, parseKml } from "./vectorParse";

const kml = (inside: string, ns = "http://www.opengis.net/kml/2.2") =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="${ns}"><Document>${inside}</Document></kml>\n`;
const place = (name: string) =>
  `<Placemark><name>${name}</name><Point><coordinates>10,20</coordinates></Point></Placemark>`;

describe("parseKml", () => {
  it("reads the placemarks of a KML file, whatever its version or prefix", () => {
    const names = (text: string) => parseKml(text).features.map((f) => f.get("name") as string);
    expect(names(kml(place("A") + place("B")))).toEqual(["A", "B"]);
    expect(names(kml(place("A"), "http://earth.google.com/kml/2.1"))).toEqual(["A"]);
    expect(names(`<kml>${place("A")}</kml>`)).toEqual(["A"]);
    const prefixed = kml(place("A"))
      .replace(/(<\/?)(\w)/g, "$1k:$2")
      .replace("xmlns=", "xmlns:k=");
    expect(names(prefixed)).toEqual(["A"]);
  });
  it("reads a file that starts with a document, a folder or a placemark", () => {
    const names = (text: string) => parseKml(text).features.map((f) => f.get("name") as string);
    const ns = `xmlns="http://www.opengis.net/kml/2.2"`;
    expect(names(`<Document ${ns}>${place("A")}<Folder>${place("B")}</Folder></Document>`)).toEqual([
      "A",
      "B",
    ]);
    expect(names(`<Folder>${place("A")}</Folder>`)).toEqual(["A"]);
    expect(names(place("A"))).toEqual(["A"]);
    const whole = `<Document>${place("A")}${place("B")}</Document>`;
    expect(() => parseKml(whole.slice(0, whole.indexOf("<name>B")))).toThrow("not complete");
    // Without a placemark it can be anything.
    for (const text of ["<Document></Document>", "<Folder><name>A</name></Folder>"])
      expect(() => parseKml(text), text).toThrow("not a KML file");
  });
  it("a file without placemarks has nothing", () => {
    expect(parseKml(kml(""))).toEqual({ features: [], unread: null });
    expect(parseKml(kml("<name>Closed areas</name><Folder></Folder>")).features).toEqual([]);
  });
  it("a file that only links to other files, or only has pictures, says nothing about places", () => {
    const link = "<NetworkLink><name>A</name><Link><href>more.kml</href></Link></NetworkLink>";
    const nameOnly = "<Placemark><name>A</name></Placemark>";
    for (const inside of [link, `<Folder>${link}${link}</Folder>`, nameOnly + link])
      expect(parseKml(kml(inside)).unread, inside).toBe("only links to other files, which are not read");
    const picture = "<GroundOverlay><Icon><href>x.png</href></Icon></GroundOverlay>";
    for (const inside of [picture, nameOnly + picture, "<PhotoOverlay></PhotoOverlay>"])
      expect(parseKml(kml(inside)).unread, inside).toBe("only has pictures, which are not shown");
    expect(() => parseKml(kml(link).slice(0, -20))).toThrow("not complete");
  });
  it("what is not read is said also when something else has a place", () => {
    const parts = {
      "<NetworkLink><Link><href>more.kml</href></Link></NetworkLink>":
        "links to other files, which are not read",
      "<GroundOverlay></GroundOverlay>": "has pictures, which are not shown",
      [place("B").replace("10,20", "here")]: "has places that cannot be read",
    };
    for (const [inside, unread] of Object.entries(parts))
      expect(parseKml(kml(inside + place("A"))), inside).toMatchObject({ unread });
  });
  it("other text is not a KML file; an error report speaks for itself", () => {
    for (const text of [
      "",
      " \n",
      "Service Unavailable",
      "<html><body>no</body></html>",
      "<gpx></gpx>",
      `{"a":1}`,
    ])
      expect(() => parseKml(text), text).toThrow("not a KML file");
    const json = { error: { code: 400, message: "Failed to execute query.", details: [] } };
    expect(() => parseKml(JSON.stringify(json))).toThrow(/^Failed to execute query\.$/);
    const xml = `<?xml version="1.0"?><ServiceExceptionReport><ServiceException>No such layer</ServiceException></ServiceExceptionReport>`;
    expect(() => parseKml(xml)).toThrow(/^No such layer$/);
  });
  it("half a file is a failure, also when its first placemarks can be read", () => {
    const whole = kml(place("A") + place("B"));
    for (const end of [whole.indexOf("<name>B"), whole.indexOf("</Document>"), whole.indexOf("<Placemark>")])
      expect(() => parseKml(whole.slice(0, end))).toThrow("not complete");
  });
  it("placemarks that cannot be read are not an empty file", () => {
    const nameOnly = "<Placemark><name>A</name></Placemark>";
    for (const text of [
      kml(place("A"), "http://www.opengis.net/kml/9.9"),
      kml(nameOnly, "http://www.opengis.net/kml/9.9"),
      kml(place("A").replace("10,20", "here")),
      kml(nameOnly + place("B").replace("10,20", "here")),
      kml(place("A").replaceAll("Point", "Model")),
      kml(place("A").replace("10,20", "")),
      kml("<Placemark><MultiGeometry></MultiGeometry></Placemark>"),
    ])
      expect(() => parseKml(text), text).toThrow("none of the placemarks can be read");
  });
  it("placemarks may have no place, and then there is nothing to draw", () => {
    const placed = (text: string) => parseKml(text).features.filter((f) => f.getGeometry());
    for (const text of [
      kml("<Placemark><name>No active storms</name></Placemark>"),
      kml("<Placemark></Placemark>"),
      "<Placemark><name>A</name></Placemark>",
    ])
      expect(placed(text), text).toEqual([]);
    expect(placed(kml("<Placemark><name>A</name></Placemark>" + place("B")))).toHaveLength(1);
  });
});

it("small faults around a file do not keep it from being read", () => {
  const names = (text: string) => parseKml(text).features.map((f) => f.get("name") as string);
  expect(names(`\n  ${kml(place("A"))}`)).toEqual(["A"]);
  expect(names(kml(place("A"), "http://www.opengis.net/kml/2.3"))).toEqual(["A"]);
  // What a Mac adds to an archive has the same name and is no KML.
  const packed = zipSync({
    "__MACOSX/._places.kml": strToU8("\0\0Mac OS X"),
    "._places.kml": strToU8("\0\0Mac OS X"),
    "places.kml": strToU8(kml(place("A"))),
  });
  expect(names(kmlText(packed))).toEqual(["A"]);
});

describe("parseGeoJson", () => {
  it("reads a collection, and refuses what is no GeoJSON", () => {
    const geometry = { type: "Point", coordinates: [10, 20] };
    const collection = (features: unknown) => JSON.stringify({ type: "FeatureCollection", features });
    expect(parseGeoJson(collection([{ type: "Feature", properties: { name: "A" }, geometry }]))).toHaveLength(
      1,
    );
    expect(parseGeoJson(collection([]))).toEqual([]);
    const [noPlace] = parseGeoJson(collection([{ type: "Feature", properties: {}, geometry: null }]));
    expect(noPlace?.getGeometry()).toBeFalsy();
    for (const text of ["", "{}", "[]", "null", "<html></html>", collection({}), collection([{}])])
      expect(() => parseGeoJson(text), text).toThrow();
  });
});
