// @vitest-environment happy-dom
// Whatever is read from a file or a service in longitude and latitude ends up at its place on the map.
import type { Feature } from "ol";
import { getCenter } from "ol/extent";
import { fromLonLat } from "ol/proj";
import { describe, expect, it } from "vitest";
import type { LonLat, ProjectionCode, SnapshotPointsSource } from "../../core/types";
import { esriToOl } from "../esriGeometry";
import { viewProjection } from "../projection";
import { featureQueryUrl } from "./arcgis";
import { pointFeatures } from "./snapshotPoints";
import { parseGeoJson, parseKml } from "./vectorParse";

const [lon, lat]: LonLat = [10.5, 60.5];
const KML = `<kml xmlns="http://www.opengis.net/kml/2.2"><Document><Placemark><name>A</name><Point><coordinates>${lon},${lat}</coordinates></Point></Placemark></Document></kml>`;
const GEOJSON = JSON.stringify({
  type: "FeatureCollection",
  features: [{ type: "Feature", properties: {}, geometry: { type: "Point", coordinates: [lon, lat] } }],
});
const POINTS: SnapshotPointsSource = { type: "snapshot-points", file: "a.json", records: "a" };

describe.each(["EPSG:3857", "EPSG:4326"] as ProjectionCode[])("on a map in %s", (code) => {
  const projection = viewProjection({ map: { projection: code } });
  const place = fromLonLat([lon, lat], projection);
  const centre = (features: Feature[]) => getCenter(features![0]!.getGeometry()!.getExtent());

  it.each([
    ["KML", () => centre(parseKml(KML, projection).features)],
    ["GeoJSON", () => centre(parseGeoJson(GEOJSON, projection))],
    ["a list of points", () => centre(pointFeatures({ a: [{ lon, lat }] }, POINTS, projection))],
    ["the answer to a click", () => getCenter(esriToOl({ x: lon, y: lat }, projection)!.getExtent())],
  ])("%s", (_, read) => {
    read().forEach((v, i) => expect(v).toBeCloseTo(place[i]!, 6));
  });
});

describe("a feature service", () => {
  const asked = (code: ProjectionCode, extent: number[]) => {
    const url = featureQueryUrl("https://s/FeatureServer/0", extent, 0.05, undefined, code);
    const p = new URL(url).searchParams;
    return { p, box: JSON.parse(p.get("geometry")!) as Record<string, unknown> };
  };
  it("is asked in the projection of the map, for its detail", () => {
    const { p, box } = asked("EPSG:4326", [1, 2, 3, 4]);
    expect([p.get("inSR"), p.get("outSR"), p.get("maxAllowableOffset")]).toEqual(["4326", "4326", "0.05"]);
    expect(box).toEqual({ xmin: 1, ymin: 2, xmax: 3, ymax: 4, spatialReference: { wkid: 4326 } });
  });
  it("is asked for nothing beyond the poles", () => {
    expect(asked("EPSG:4326", [-200, -99, 20, 95]).box).toMatchObject({ xmin: -200, ymin: -90, ymax: 90 });
    expect(asked("EPSG:3857", [-3e7, -3e7, 1, 2]).box).toMatchObject({ xmin: -3e7, ymin: -3e7, ymax: 2 });
  });
});
