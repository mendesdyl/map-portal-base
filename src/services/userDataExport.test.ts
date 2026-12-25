import { describe, expect, it } from "vitest";
import type { UserFeatureCollection } from "./userData";
import { exportFileName, featureName, kmlColor, toGeoJson, toKml } from "./userDataExport";

const data: UserFeatureCollection = {
  type: "FeatureCollection",
  features: [
    {
      type: "Feature",
      geometry: { type: "Point", coordinates: [-70, 36] },
      properties: { Name: "A & <B>", n: 3 },
    },
    {
      type: "Feature",
      geometry: {
        type: "LineString",
        coordinates: [
          [0, 0],
          [1, 1],
        ],
      },
      properties: { color: "#d93025" },
    },
    {
      type: "Feature",
      geometry: {
        type: "Polygon",
        coordinates: [
          [
            [0, 0],
            [1, 0],
            [1, 1],
            [0, 0],
          ],
        ],
      },
      properties: {},
    },
  ],
};

describe("export", () => {
  it("GeoJSON keeps geometry and tags the layer", () => {
    const out = JSON.parse(toGeoJson([{ title: "L", data }]));
    expect(out.features).toHaveLength(3);
    expect(out.features[0].properties).toMatchObject({ Name: "A & <B>", layer: "L" });
  });
  it("KML escapes text and writes each geometry", () => {
    const kml = toKml([{ title: "L & M", data }], "Sea & Sky");
    expect(kml).toContain("<Document><name>Sea &amp; Sky My data</name>");
    expect(kml).toContain("<name>L &amp; M</name>");
    expect(kml).toContain("<name>A &amp; &lt;B&gt;</name>");
    expect(kml).toContain("<Point><coordinates>-70,36</coordinates></Point>");
    expect(kml).toContain("<LineString><coordinates>0,0 1,1</coordinates></LineString>");
    expect(kml).toContain("<outerBoundaryIs>");
    expect(kml).toContain("<color>ff2530d9</color>");
  });
  it("names features and files", () => {
    expect(featureName(data.features[0]!, "x")).toBe("A & <B>");
    expect(featureName(data.features[1]!, "fallback")).toBe("fallback");
    expect(kmlColor("#1a73e8")).toBe("ffe8731a");
    const now = new Date("2026-12-14T10:00:00Z");
    expect(exportFileName("My Portal (test)", "kml", now)).toBe("my-portal-test-my-data-20261214.kml");
    expect(exportFileName("…", "geojson", now)).toBe("my-data-20261214.geojson");
  });
});
