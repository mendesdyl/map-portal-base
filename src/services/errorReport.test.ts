import { describe, expect, it } from "vitest";
import { checkGeoJson, jsonError, readList, reportedError } from "./errorReport";

describe("jsonError", () => {
  it("gives the service's own words, or says that there was an error", () => {
    expect(jsonError({ error: { code: 400, message: "Failed to\n execute query.", details: [] } })).toBe(
      "Failed to execute query.",
    );
    expect(jsonError({ error: "Invalid token" })).toBe("Invalid token");
    expect(jsonError({ error: { code: 499, message: "" } })).toBe("499");
    expect(jsonError({ status: "error", messages: ["Not supported.", "x"], code: 400 })).toBe(
      "Not supported.",
    );
    for (const json of [{ error: {} }, { error: true }, { status: "error" }])
      expect(jsonError(json)).toBe("the service reported an error");
    expect(jsonError({ error: "x".repeat(900) })).toHaveLength(200);
  });
  it("is null for an answer without an error", () => {
    for (const json of [{ features: [] }, { error: null }, { status: "ok" }, [], null, "error", 7])
      expect(jsonError(json)).toBeNull();
  });
});

describe("reportedError", () => {
  it("reads JSON and the XML reports of map services", () => {
    expect(reportedError(` {"error":{"message":"No"}}`)).toBe("No");
    const wms = `<?xml version="1.0"?><ServiceExceptionReport><ServiceException code="LayerNotDefined">\n No such layer\n</ServiceException></ServiceExceptionReport>`;
    expect(reportedError(wms)).toBe("No such layer");
    const ows = `<ows:ExceptionReport><ows:Exception><ows:ExceptionText><![CDATA[Bad date]]></ows:ExceptionText></ows:Exception></ows:ExceptionReport>`;
    expect(reportedError(ows)).toBe("Bad date");
    expect(reportedError(`<ServiceException code="x"></ServiceException>`)).toBe(
      "the service reported an error",
    );
  });
  it("is null for anything else", () => {
    for (const text of ["", "Service Unavailable", `{"error":`, `{"features":[]}`, "<kml/>", "<html></html>"])
      expect(reportedError(text)).toBeNull();
  });
});

describe("readList", () => {
  const number = (v: unknown) => (typeof v === "number" ? v : null);
  it("tells an empty list from one that cannot be read", () => {
    expect(readList([], number, "numbers")).toEqual([]);
    expect(readList([0, "x", 2], number, "numbers")).toEqual([0, 2]);
    expect(() => readList(["x", null], number, "numbers")).toThrow("none of the numbers can be read");
    for (const json of [undefined, null, {}, "text"])
      expect(() => readList(json, number, "numbers")).toThrow("not a list of numbers");
  });
  it("keeps entries that are lists themselves", () => {
    expect(readList([[1, 2]], (v) => v as number[], "pairs")).toEqual([[1, 2]]);
  });
});

describe("checkGeoJson", () => {
  const point = { type: "Point", coordinates: [1, 2] };
  const feature = { type: "Feature", properties: null, geometry: point };
  const collection = (features: unknown) => ({ type: "FeatureCollection", features });
  it("takes a collection, an empty one too, a feature and a bare geometry", () => {
    const noPlace = { ...feature, geometry: null };
    for (const json of [
      collection([]),
      collection([feature]),
      collection([noPlace, feature]),
      collection([noPlace, noPlace]), // RFC 7946, 3.2: a feature without a location
      noPlace,
      feature,
      point,
    ])
      expect(() => checkGeoJson(json)).not.toThrow();
  });
  it("throws for anything else, with the service's own words if there are any", () => {
    expect(() => checkGeoJson({ error: { message: "Failed to execute query." } })).toThrow(
      "Failed to execute",
    );
    for (const json of [{}, [], null, "text", 7, { features: [] }])
      expect(() => checkGeoJson(json)).toThrow("not a GeoJSON file");
    for (const features of [undefined, null, {}, "none"])
      expect(() => checkGeoJson(collection(features))).toThrow("not a list of features");
    const { geometry: _, ...lacksIt } = feature;
    const noPlace = { ...feature, geometry: null };
    for (const features of [
      [{}],
      [null],
      [lacksIt],
      [noPlace, lacksIt],
      [noPlace, { ...feature, geometry: {} }],
    ])
      expect(() => checkGeoJson(collection(features))).toThrow("none of the features can be read");
    expect(() => checkGeoJson(lacksIt)).toThrow("none of the features can be read");
  });
});
