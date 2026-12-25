import { describe, expect, it, vi } from "vitest";
import { createSnapshotClient } from "./snapshots";

const res = (body: unknown, ok = true) => ({ ok, json: async () => body }) as Response;

describe("snapshot client", () => {
  it("loads from <base>/<snapshotsPath> and caches per file", async () => {
    const get = vi.fn(async () => res({ generated: "x", layers: { sla: { latest: "2026-12-13" } } }));
    const c = createSnapshotClient("/portal/", "snapshots/", get);
    expect((await c.latest())?.layers.sla?.latest).toBe("2026-12-13");
    await c.latest();
    expect(get).toHaveBeenCalledTimes(1);
    expect(get).toHaveBeenCalledWith("/portal/snapshots/latest.json");
    expect(c.url("kml/ndbc.kml")).toBe("/portal/snapshots/kml/ndbc.kml");
  });
  it("returns null when a snapshot is missing or the request fails", async () => {
    const c = createSnapshotClient("/", "snapshots/", async (u) =>
      u.includes("sectors") ? res(null, false) : Promise.reject(new Error("offline")),
    );
    expect(await c.sectors("chl750-viirsv")).toBeNull();
    expect(await c.latest()).toBeNull();
  });
});
