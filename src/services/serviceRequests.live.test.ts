// Opt-in (LIVE=1): one request to the real service, checking what the source relies on.
import { describe, expect, it } from "vitest";
import type { GibsWmtsSource } from "../core/types";
import { parseColormap } from "./gibsColormap";
import * as r from "./serviceRequests";
import { dayWindow } from "../time/window";

const day = new Date(Date.now() - 6 * 86_400_000).toISOString().slice(0, 10);
const slot = dayWindow(day);
const time = { step: "P1D" };
const tile = { z: 3, x: 2, y: 3 };
const get = async (url: string) => {
  const res = await fetch(url, { headers: { Origin: "http://localhost" } });
  expect(res.status, url).toBe(200);
  expect(res.headers.get("access-control-allow-origin"), url).toBe("*");
  return res;
};

describe.skipIf(!process.env["LIVE"])("repainted service (live)", () => {
  it("GIBS tile and colour map", async () => {
    const src: GibsWmtsSource = {
      type: "gibs-wmts",
      url: "https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/GHRSST_L4_MUR_Sea_Surface_Temperature/default/{YYYY}-{MM}-{DD}/GoogleMapsCompatible_Level7/{z}/{y}/{x}.png",
      layer: "GHRSST_L4_MUR_Sea_Surface_Temperature",
      maxZoom: 7,
      colormap: "https://gibs.earthdata.nasa.gov/colormaps/v1.3/GHRSST_Sea_Surface_Temperature.xml",
      time,
    };
    expect(parseColormap(await (await get(src.colormap)).text()).classes.length).toBeGreaterThan(200);
    await get(r.gibsTileUrl(src, slot, tile));
  }, 60_000);
});
