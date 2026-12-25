// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import app from "../../../public/config/app.json";
import reference from "../../../public/config/layers/reference.json";
import type { AppConfig, LayerConfig, LayerInstance } from "../../core/types";
import { dayWindow } from "../../time/window";
import { checkAvailability } from "../../services/availability";
import { createSnapshotClient } from "../../services/snapshots";
import type { LayerContext } from "../registry";
import { MISSING, snapshotVectorAvailability, snapshotVectorLayer } from "./snapshotVector";

const st = dayWindow("2026-12-10");

const appCfg = app as unknown as AppConfig;
const antennas = (reference.layers as unknown as LayerConfig[]).find((l) => l.id === "antennas")!;
const buoys = {
  ...antennas,
  id: "buoys",
  source: { ...antennas.source, file: "buoys.geojson" },
} as LayerConfig;
const snaps = [antennas, buoys];
const snapshots = { url: (f: string) => `http://localhost/snapshots/${f}` } as never;
const ctx = (): LayerContext => ({ app: appCfg, status: vi.fn(), clearStatus: vi.fn(), snapshots }) as never;
const mk = (id: string): LayerInstance => ({ uid: `u-${id}`, id, opacity: 1, visible: true });
const GEOJSON = JSON.stringify({
  type: "FeatureCollection",
  owners: ["Test owner"],
  features: [
    {
      type: "Feature",
      properties: { id: "46108", owner: 0 },
      geometry: { type: "Point", coordinates: [-70, 40] },
    },
  ],
});
afterEach(() => vi.unstubAllGlobals());

describe("snapshot-vector factory", () => {
  it("loads the snapshot file, not the origin", async () => {
    const urls: string[] = [];
    vi.stubGlobal("fetch", (u: string) => {
      urls.push(u);
      return Promise.resolve(new Response(GEOJSON));
    });
    const c = ctx();
    const h = snapshotVectorLayer(antennas, mk(antennas.id), st, c);
    await vi.waitFor(() =>
      expect(
        (h.layer as unknown as { getSource(): import("ol/source/Vector").default }).getSource().getFeatures(),
      ).toHaveLength(1),
    );
    expect(urls).toEqual(["http://localhost/snapshots/antennas.geojson"]);
    expect(c.status).not.toHaveBeenCalledWith(expect.objectContaining({ level: "error" }));
  });

  it("says 'unavailable' when the snapshot is a 404", async () => {
    vi.stubGlobal("fetch", () => Promise.resolve(new Response("", { status: 404 })));
    const c = ctx();
    snapshotVectorLayer(antennas, mk(antennas.id), st, c);
    await vi.waitFor(() =>
      expect(c.status).toHaveBeenCalledWith(
        expect.objectContaining({ level: "error", text: expect.stringContaining("unavailable") }),
      ),
    );
  });

  it("treats an HTML fallback page as missing", async () => {
    vi.stubGlobal("fetch", () => Promise.resolve(new Response("<!doctype html><html></html>")));
    const c = ctx();
    snapshotVectorLayer(antennas, mk(antennas.id), st, c);
    await vi.waitFor(() =>
      expect(c.status).toHaveBeenCalledWith(expect.objectContaining({ level: "error" })),
    );
  });

  it("availability reads the snapshot index once and sends no HEAD request", async () => {
    const fetchSpy = vi.fn(() => Promise.reject(new Error("no network expected")));
    vi.stubGlobal("fetch", fetchSpy);
    let reads = 0;
    const withIndex = (files: Record<string, unknown> | null) =>
      ({
        url: (f: string) => `http://localhost/snapshots/${f}`,
        index: () => {
          reads++;
          return Promise.resolve(files ? { generated: "x", files } : null);
        },
      }) as never;
    const listed = { "antennas.geojson": { generated: "x", ok: true } };
    const snaps1 = withIndex(listed);
    expect(
      await checkAvailability(snapshotVectorAvailability, antennas, {
        app: appCfg,
        snapshots: snaps1,
        when: st,
      }),
    ).toBeNull();
    expect(reads).toBe(1);
    // A file the index does not list is missing.
    expect(
      await checkAvailability(snapshotVectorAvailability, antennas, {
        app: appCfg,
        snapshots: withIndex({}),
        when: st,
      }),
    ).toBe(MISSING);
    // No readable index: assume available (the loader reports a missing file when switched on).
    expect(
      await checkAvailability(snapshotVectorAvailability, antennas, {
        app: appCfg,
        snapshots: withIndex(null),
        when: st,
      }),
    ).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("every snapshot layer shares the client's cached index read", async () => {
    const urls: string[] = [];
    const client = createSnapshotClient("/", "snapshots/", (u) => {
      urls.push(u);
      return Promise.resolve(Response.json({ files: { "antennas.geojson": { ok: true } } }));
    });
    const env = { app: appCfg, snapshots: client, when: st };
    const results = await Promise.all(
      snaps.map((l) => checkAvailability(snapshotVectorAvailability, l, env)),
    );
    expect(urls).toEqual(["/snapshots/index.json"]);
    expect(results.filter((r) => r === null)).toHaveLength(1);
  });
});
