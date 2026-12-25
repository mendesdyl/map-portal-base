import { describe, expect, it } from "vitest";
import type { GibsWmtsSource } from "../core/types";
import * as r from "./serviceRequests";

const slot = { date: "2026-12-20", time: null };
const time = { code: "d", step: "P1D" };
const gibs: GibsWmtsSource = {
  type: "gibs-wmts",
  url: "https://g.example/{YYYY}-{MM}-{DD}/L7/{z}/{y}/{x}.png",
  layer: "L",
  maxZoom: 7,
  colormap: "https://g.example/c.xml",
  time,
};
describe("requests", () => {
  it("fills GIBS time and tile tokens", () => {
    expect(r.gibsTileUrl(gibs, slot, { z: 3, x: 2, y: 3 })).toBe("https://g.example/2026-12-20/L7/3/3/2.png");
  });
  it("finds the tile and pixel under a point", () => {
    // The inverse: longitude and latitude of a position in tiles from the top left corner.
    const lonOf = (x: number, z: number) => (x / 2 ** z) * 360 - 180;
    const latOf = (y: number, z: number) =>
      (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / 2 ** z))) * 180) / Math.PI;
    const at = r.tileAt(-72.3, 31.4, 3);
    expect(at).toMatchObject({ z: 3, x: 2, y: 3 });
    expect(lonOf(at.x + at.i / 256, 3)).toBeCloseTo(-72.3, 0);
    expect(latOf(at.y + at.j / 256, 3)).toBeCloseTo(31.4, 0);
  });
});

describe("serviceRange", () => {
  it("gives the colour range in the server's units", () => {
    const [a, b] = r.serviceRange([273.15, 310.5], { units: { offset: 273.15 } });
    expect(a).toBeCloseTo(0, 9);
    expect(b).toBeCloseTo(37.35, 9);
    expect(r.serviceRange([1, 5], {})).toEqual([1, 5]);
    expect(r.serviceRange([1, 5], { units: { scale: -1 } })).toEqual([-5, -1]);
  });
});
