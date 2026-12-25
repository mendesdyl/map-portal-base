import { describe, expect, it } from "vitest";
import { parseColormap } from "./gibsColormap";

// Excerpts of the published files (colormaps/v1.3).
const SST = `<ColorMaps><ColorMap title="No Data"><Entries>
  <ColorMapEntry rgb="0,0,0" transparent="true" nodata="true" ref="0"/></Entries></ColorMap>
  <ColorMap title="Sea Surface Temperature" units="°C"><Entries>
  <ColorMapEntry rgb="43,0,26" transparent="false" sourceValue="[-INF,0.00)" value="[-INF,0.00)" ref="1"/>
  <ColorMapEntry rgb="45,0,28" transparent="false" sourceValue="[0.00,0.15)" value="[0.00,0.15)" ref="2"/>
  <ColorMapEntry rgb="48,0,31" transparent="false" sourceValue="[0.15,0.30)" value="[0.15,0.30)" ref="3"/>
  <ColorMapEntry rgb="107,2,0" transparent="false" sourceValue="[32.00,+INF)" value="[32.00,+INF)" ref="4"/>
  </Entries></ColorMap></ColorMaps>`;
const CHL = `<ColorMap><Entries>
  <ColorMapEntry rgb="147,0,108" transparent="false" value="(-INF,0.0100)" ref="1"/>
  <ColorMapEntry rgb="144,0,111" transparent="false" value="[0.0100,0.0103)" ref="2"/>
  <ColorMapEntry rgb="115,0,0" transparent="false" value="[18.834,19.408)" ref="3"/>
  </Entries></ColorMap>`;

describe("parseColormap", () => {
  it("maps colours back to classes and their midpoints", () => {
    const map = parseColormap(SST);
    expect(map.classOf(45, 0, 28)).toMatchObject({ lo: 0, hi: 0.15, value: 0.075 });
    expect(map.classOf(43, 0, 26)).toMatchObject({ lo: null, hi: 0 });
    expect(map.classOf(43, 0, 26)?.value).toBeLessThan(0);
    expect(map.classOf(107, 2, 0)?.value).toBeGreaterThan(32);
  });
  it("uses the geometric middle for logarithmic classes", () => {
    expect(parseColormap(CHL).classOf(115, 0, 0)?.value).toBeCloseTo(Math.sqrt(18.834 * 19.408), 6);
  });
  it("takes the nearest colour within a small distance, else no data", () => {
    const map = parseColormap(SST);
    expect(map.classOf(46, 0, 28)?.lo).toBe(0);
    expect(map.classOf(200, 200, 200)).toBeNull();
    expect(map.classOf(0, 0, 0)).toBeNull();
  });
  it("knows the colours that stand for no value from those of another map", () => {
    const map = parseColormap(SST);
    expect(map.noValue(0, 0, 0)).toBe(true);
    expect(map.noValue(45, 0, 28)).toBe(false); // has a value
    expect(map.noValue(200, 200, 200)).toBe(false); // not in the map
    const cloud = CHL.replace(
      "</Entries>",
      `<ColorMapEntry rgb="250,250,250" value="Cloud" ref="9"/></Entries>`,
    );
    expect(parseColormap(cloud).classOf(250, 250, 250)).toBeNull();
    expect(parseColormap(cloud).noValue(250, 250, 250)).toBe(true);
  });
  it("rejects other text, and a map that was cut off", () => {
    expect(() => parseColormap("<html/>")).toThrow();
    expect(() => parseColormap("<ColorMaps><ColorMap></ColorMap></ColorMaps>")).toThrow();
    for (const xml of [SST, CHL])
      expect(() => parseColormap(xml.slice(0, xml.lastIndexOf("</")))).toThrow("Not a whole");
  });
});
