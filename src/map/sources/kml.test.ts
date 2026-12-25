// @vitest-environment happy-dom
import { strToU8, zipSync } from "fflate";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import app from "../../../public/config/app.json";
import reference from "../../../public/config/layers/reference.json";
import type { AppConfig, LayerConfig, LayerInstance } from "../../core/types";
import { dayWindow } from "../../time/window";
import type { LayerContext } from "../registry";
import { kmlLayer, kmlUnavailable } from "./kml";

const KML = `<kml xmlns="http://www.opengis.net/kml/2.2"><Document><Placemark><Point><coordinates>-70,40</coordinates></Point></Placemark></Document></kml>`;
const appCfg = app as unknown as AppConfig;
const kml = (id: string, url: string, format: "kml" | "kmz" = "kml") =>
  ({
    id,
    title: id,
    group: "events",
    kind: "overlay",
    status: "active",
    source: { type: "kml", url, format },
  }) as LayerConfig;
const HOST = "https://sampleserver6.arcgisonline.com"; // marked CORS in app.json
const all = [
  kml("tracks", `${HOST}/tracks/{YYYYMMDD}_track.kml`),
  kml("tracks-zipped", `${HOST}/tracks/{YYYY}/{JJJ}.kmz`, "kmz"),
  ...(reference.layers as unknown as LayerConfig[]),
];
const kmlLayers = all.filter((l) => l.source.type === "kml");
const find = (id: string) => all.find((l) => l.id === id)!;
const ctx = (): LayerContext =>
  ({
    app: appCfg,
    status: vi.fn(),
    clearStatus: vi.fn(),
    snapshots: { url: (f: string) => `http://localhost/snapshots/${f}` },
  }) as never;
const mk = (id: string): LayerInstance => ({ uid: `u-${id}`, id, opacity: 1, visible: true });
const features = (h: { layer: unknown }) =>
  (h.layer as import("ol/layer/Vector").default).getSource()!.getFeatures().length;
const settle = () => new Promise((r) => setTimeout(r, 20));
// The loaders import the parser on demand; load it once up front so a busy machine (parallel test
// runs) doesn't turn that first import into a timing failure. Positive checks also wait for the result.
beforeAll(async () => {
  await import("./vectorParse");
});

function mockFetch(handler: (url: string) => Response) {
  const urls: string[] = [];
  vi.stubGlobal("fetch", (url: string) => {
    urls.push(url);
    return Promise.resolve(handler(url));
  });
  return urls;
}
afterEach(() => vi.unstubAllGlobals());

describe("kml factory", () => {
  it("requests the URL for the selected date, and again when the date changes", async () => {
    const urls = mockFetch(() => new Response(KML));
    const cfg = find("tracks");
    const h = kmlLayer(cfg, mk(cfg.id), dayWindow("2026-12-10"), ctx());
    await vi.waitFor(() => expect(features(h)).toBe(1));
    expect(urls).toEqual(["https://sampleserver6.arcgisonline.com/tracks/20261210_track.kml"]);
    h.update(mk(cfg.id), dayWindow("2026-12-09"));
    await vi.waitFor(() => expect(urls[1]).toContain("20261209_track.kml"));
    h.update(mk(cfg.id), dayWindow("2026-12-09"));
    expect(urls).toHaveLength(2); // same date: no new request
  });

  it("asks for a file of several days where the address says so, and names them when there is none", async () => {
    const urls = mockFetch(() => new Response("nope", { status: 404 }));
    const c = ctx();
    const cfg = kml("weeks", `${HOST}/weeks/{start}_{end}.kml`);
    const week = dayWindow("2026-12-10", 7);
    kmlLayer(cfg, mk(cfg.id), week, c);
    await vi.waitFor(() =>
      expect(c.status).toHaveBeenCalledWith(
        expect.objectContaining({
          text: "weeks: no file for 2026-12-04 to 2026-12-10",
          noData: { layerId: "weeks", when: week },
        }),
      ),
    );
    expect(urls).toEqual([`${HOST}/weeks/2026-12-04_2026-12-10.kml`]);
  });

  it("unzips KMZ overlays", async () => {
    mockFetch(() => new Response(zipSync({ "20261210_track.kml": strToU8(KML) })));
    const cfg = find("tracks-zipped");
    const h = kmlLayer(cfg, mk(cfg.id), dayWindow("2026-12-10"), ctx());
    await vi.waitFor(() => expect(features(h)).toBe(1));
  });

  it("reports a missing day instead of showing the previous day's file", async () => {
    mockFetch((u) => (u.includes("20261210") ? new Response(KML) : new Response("nope", { status: 404 })));
    const c = ctx();
    const cfg = find("tracks");
    const h = kmlLayer(cfg, mk(cfg.id), dayWindow("2026-12-10"), c);
    await settle();
    h.update(mk(cfg.id), dayWindow("2026-12-09"));
    await vi.waitFor(() =>
      expect(c.status).toHaveBeenCalledWith(
        expect.objectContaining({ level: "error", text: expect.stringContaining("no file for 2026-12-09") }),
      ),
    );
    expect(features(h)).toBe(0);
  });

  it("loads a static reference KMZ once, whatever the date", async () => {
    const urls = mockFetch(() => new Response(zipSync({ "doc.kml": strToU8(KML) })));
    const cfg = find("cities");
    const h = kmlLayer(cfg, mk(cfg.id), dayWindow("2026-12-10"), ctx());
    await settle();
    h.update(mk(cfg.id), dayWindow("2026-12-01"));
    expect(urls).toEqual([(cfg.source as { url: string }).url]);
  });

  it("never fetches a host that is not CORS-enabled and has no snapshot", () => {
    const urls = mockFetch(() => new Response(KML));
    const cfg = {
      ...find("cities"),
      source: { type: "kml", url: "https://closed.example/x.kml", format: "kml" },
    } as LayerConfig;
    const c = ctx();
    kmlLayer(cfg, mk("x"), dayWindow("2026-12-10"), c);
    expect(urls).toEqual([]);
    expect(c.status).toHaveBeenCalledWith(expect.objectContaining({ level: "error" }));
  });

  it("reads a non-CORS feed from its snapshot", async () => {
    const urls = mockFetch(() => new Response(KML));
    const cfg = {
      ...find("cities"),
      source: { type: "kml", url: "https://closed.example/x.kml", format: "kml", snapshot: "feed.kml" },
    } as LayerConfig;
    kmlLayer(cfg, mk("x"), dayWindow("2026-12-10"), ctx());
    await settle();
    expect(urls).toEqual(["http://localhost/snapshots/feed.kml"]);
  });

  it("every configured KML layer is on a CORS-enabled host (or has a snapshot)", () => {
    expect(kmlLayers.length).toBeGreaterThanOrEqual(3);
    for (const l of kmlLayers) expect(kmlUnavailable(l as never, appCfg), l.id).toBeNull();
  });

  it("builds every KML layer for a date without throwing", () => {
    mockFetch(() => new Response(KML));
    for (const l of kmlLayers) {
      const h = kmlLayer(l, mk(l.id), dayWindow("2026-12-10"), ctx());
      h.dispose?.();
    }
  });
});
