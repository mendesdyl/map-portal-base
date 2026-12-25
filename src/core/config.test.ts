import { describe, expect, it } from "vitest";
import {
  buildConfig,
  isCorsHost,
  isFrameHost,
  legacyIndex,
  loadConfig,
  resolveTree,
  treeLayerIds,
} from "./config";
import type { AppConfig, LayerConfig } from "./types";

const app = {
  hosts: { "www.star.nesdis.noaa.gov": { cors: true }, "coastwatch.noaa.gov": { cors: false } },
  layerFiles: ["layers/a.json"],
} as unknown as AppConfig;
const layer = (id: string, legacyId?: string): LayerConfig => ({
  id,
  title: id,
  group: "g",
  kind: "data",
  status: "active",
  source: { type: "geojson", url: "u" },
  ...(legacyId ? { legacyId } : {}),
});

describe("config", () => {
  it("loads app, tree, palettes and every layer file", async () => {
    const files: Record<string, unknown> = {
      "/base/config/app.json": app,
      "/base/config/layertree.json": { groups: [{ id: "g", title: "G", layers: ["x"] }] },
      "/base/config/palettes.json": { palettes: [] },
      "/base/config/layers/a.json": { layers: [layer("x", "oldX")] },
    };
    const cfg = await loadConfig("/base", async (u) => files[u]);
    expect([...cfg.layers.keys()]).toEqual(["x"]);
    expect(legacyIndex(cfg).get("oldX")).toBe("x");
  });
  it("loads the tour and notices when app.json names files", async () => {
    const tour = { prompt: { text: "t", button: "b", dismiss: "d" }, steps: [] };
    const notices = { notices: [] };
    const files: Record<string, unknown> = {
      "/b/config/app.json": { ...app, tourFile: "tour.json", noticesFile: "notices.json", layerFiles: [] },
      "/b/config/layertree.json": { groups: [] },
      "/b/config/palettes.json": { palettes: [] },
      "/b/config/tour.json": tour,
      "/b/config/notices.json": notices,
    };
    const c = await loadConfig("/b", async (u) => files[u]);
    expect(c.tour).toEqual(tour);
    expect(c.notices).toEqual(notices);
  });
  it("loads the My data options when app.json names a file", async () => {
    const ud = { limits: {}, marker: {}, colors: [], icons: [] };
    const files: Record<string, unknown> = {
      "/b/config/app.json": { ...app, userDataFile: "userdata.json", layerFiles: [] },
      "/b/config/layertree.json": { groups: [] },
      "/b/config/palettes.json": { palettes: [] },
      "/b/config/userdata.json": ud,
    };
    expect((await loadConfig("/b", async (u) => files[u])).userData).toEqual(ud);
  });
  it("starts every fetch before any resolves (two waves: app/tree/palettes, then the rest)", async () => {
    const full = {
      ...app,
      layerFiles: ["layers/a.json", "layers/b.json"],
      toolkitFile: "tk.json",
      userDataFile: "ud.json",
      tourFile: "tour.json",
      noticesFile: "n.json",
    };
    const data: Record<string, unknown> = {
      "/b/config/app.json": full,
      "/b/config/layertree.json": { groups: [] },
      "/b/config/palettes.json": { palettes: [] },
      "/b/config/layers/a.json": { layers: [layer("a")] },
      "/b/config/layers/b.json": { layers: [layer("b")] },
      "/b/config/tk.json": { tk: 1 },
      "/b/config/ud.json": { ud: 1 },
      "/b/config/tour.json": { tour: 1 },
      "/b/config/n.json": { n: 1 },
    };
    const started: string[] = [];
    const release: Record<string, () => void> = {};
    const get = (u: string) =>
      new Promise<unknown>((res) => {
        started.push(u);
        release[u] = () => res(data[u]);
      });
    const seen: unknown[] = [];
    const p = loadConfig("/b", get, (a) => seen.push(a));
    await Promise.resolve();
    // First wave is all in flight with nothing resolved yet.
    expect(started.sort()).toEqual(
      ["/b/config/app.json", "/b/config/layertree.json", "/b/config/palettes.json"].sort(),
    );
    release["/b/config/app.json"]!();
    await new Promise((r) => setTimeout(r, 0));
    expect(seen).toEqual([full]);
    // Second wave: all six remaining files requested while tree and palettes are still pending.
    expect(started.length).toBe(9);
    for (const u of Object.keys(release)) release[u]!();
    const c = await p;
    expect([...c.layers.keys()]).toEqual(["a", "b"]);
    expect(c.notices).toEqual({ n: 1 });
  });
  it("rejects when any file fails", async () => {
    const get = async (u: string) => {
      if (u.endsWith("palettes.json")) throw new Error("boom");
      return u.endsWith("app.json") ? { ...app, layerFiles: [] } : { groups: [] };
    };
    await expect(loadConfig("/b", get)).rejects.toThrow("boom");
  });
  it("rejects duplicate ids", () => {
    expect(() => buildConfig(app, [layer("x"), layer("x")], [], [])).toThrow(/Duplicate/);
  });
  it("only allows crossOrigin on hosts marked CORS", () => {
    expect(isCorsHost(app, "https://www.star.nesdis.noaa.gov/a.png")).toBe(true);
    expect(isCorsHost(app, "https://coastwatch.noaa.gov/thredds/wms")).toBe(false);
    expect(isCorsHost(app, "https://unknown.example/x")).toBe(false);
    expect(isCorsHost(app, "not a url")).toBe(false);
  });
  it("only frames hosts marked frame: true", () => {
    const framed = { ...app, hosts: { "coastwatch.noaa.gov": { cors: false, frame: true } } };
    expect(isFrameHost(framed, "https://coastwatch.noaa.gov/erddap/x.htmlTable")).toBe(true);
    expect(isFrameHost(app, "https://coastwatch.noaa.gov/erddap/x.htmlTable")).toBe(false);
    expect(isFrameHost(framed, "https://cwcgom.aoml.noaa.gov/erddap/x.htmlTable")).toBe(false);
    expect(isFrameHost(framed, "not a url")).toBe(false);
  });
  it("flattens tree layer ids in order", () => {
    expect(
      treeLayerIds([
        { id: "a", title: "A", layers: ["1"], children: [{ id: "b", title: "B", layers: ["2"] }] },
      ]),
    ).toEqual(["1", "2"]);
  });

  it("expands include by group and kind, keeping explicit ids first, and prunes empty groups", () => {
    const list = [
      layer("a"),
      layer("b"),
      { ...layer("c"), group: "other" },
      { ...layer("d"), kind: "imagery" as const },
    ];
    const tree = resolveTree(
      [
        { id: "g", title: "G", layers: ["b"], include: { group: "g", kind: "data" } },
        { id: "empty", title: "E", include: { group: "none" } },
        { id: "parent", title: "P", children: [{ id: "o", title: "O", include: { group: "other" } }] },
      ],
      list,
    );
    expect(tree.map((n) => n.id)).toEqual(["g", "parent"]);
    expect(tree[0]!.layers).toEqual(["b", "a"]);
    expect(tree[1]!.children![0]!.layers).toEqual(["c"]);
    expect("include" in tree[0]!).toBe(false);
  });
});
