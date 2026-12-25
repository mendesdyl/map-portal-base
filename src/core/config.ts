// Loads and indexes a portal's JSON config (the demo's is public/config). Structural validation happens at build
// time (scripts/validate-config.mjs); here we only check what the code relies on at runtime.
import type {
  AppConfig,
  Config,
  ToolkitConfig,
  LayerConfig,
  UserDataConfig,
  LayerTreeNode,
  PaletteConfig,
  ServicesConfig,
  UnitsConfig,
} from "./types";
import type { TourConfig } from "./tour";
import type { NoticesConfig } from "./notices";

export type Fetcher = (url: string) => Promise<unknown>;

export const fetchJson = async (url: string, signal?: AbortSignal): Promise<unknown> => {
  const res = await fetch(url, signal ? { signal } : undefined);
  if (!res.ok) throw new Error(`Failed to load ${url}: HTTP ${res.status}`);
  return res.json();
};

interface LayerFile {
  layers: LayerConfig[];
}

/**
 * folderUrl is the folder with app.json, e.g. "/config/".
 * Every file is fetched concurrently: app.json, the tree and the palettes first, and the moment
 * app.json arrives (it names the rest) all layer files and optional files at once. `onApp` is
 * called with app.json as soon as it is in, so the caller can start other fetches that need it.
 */
export async function loadConfig(
  folderUrl: string,
  get: Fetcher = (url) => fetchJson(url),
  onApp?: (app: AppConfig) => void,
): Promise<Config> {
  const root = folderUrl.replace(/\/?$/, "/");
  const opt = <T>(file: string | undefined): Promise<T | undefined> =>
    file ? (get(root + file) as Promise<T>) : Promise.resolve(undefined);
  const appP = get(`${root}app.json`) as Promise<AppConfig>;
  const rest = appP.then((app) => {
    onApp?.(app);
    return Promise.all([
      Promise.all(app.layerFiles.map((f) => get(root + f) as Promise<LayerFile>)),
      opt<ToolkitConfig>(app.toolkitFile),
      opt<UserDataConfig>(app.userDataFile),
      opt<TourConfig>(app.tourFile),
      opt<NoticesConfig>(app.noticesFile),
      opt<UnitsConfig>(app.unitsFile),
      opt<ServicesConfig>(app.servicesFile),
    ]);
  });
  const [app, tree, palettes, [files, toolkit, userData, tour, notices, units, services]] = await Promise.all(
    [
      appP,
      get(`${root}layertree.json`) as Promise<{ groups: LayerTreeNode[] }>,
      get(`${root}palettes.json`) as Promise<{ palettes: PaletteConfig[] }>,
      rest,
    ],
  );
  const config = buildConfig(
    app,
    files.flatMap((f) => f.layers),
    tree.groups,
    palettes.palettes,
  );
  return {
    ...config,
    ...(toolkit ? { toolkit } : {}),
    ...(userData ? { userData } : {}),
    ...(tour ? { tour } : {}),
    ...(notices ? { notices } : {}),
    ...(units ? { units } : {}),
    ...(services ? { services: new Map(services.services.map((s) => [s.id, s])) } : {}),
  };
}

export function buildConfig(
  app: AppConfig,
  layerList: LayerConfig[],
  tree: LayerTreeNode[],
  palettes: PaletteConfig[],
): Config {
  const layers = new Map<string, LayerConfig>();
  for (const l of layerList) {
    if (layers.has(l.id)) throw new Error(`Duplicate layer id in config: ${l.id}`);
    layers.set(l.id, l);
  }
  return { app, layers, tree: resolveTree(tree, layerList), palettes };
}

/**
 * Expand each node's `include` into `layers` (explicit ids first, then matches in config order)
 * and drop groups left with no layers, so an empty family doesn't show an empty heading.
 */
export function resolveTree(nodes: LayerTreeNode[], layerList: LayerConfig[]): LayerTreeNode[] {
  const out: LayerTreeNode[] = [];
  for (const n of nodes) {
    const ids = [...(n.layers ?? [])];
    if (n.include) {
      const { group, kind } = n.include;
      for (const l of layerList) {
        if (
          (group === undefined || l.group === group) &&
          (kind === undefined || l.kind === kind) &&
          !ids.includes(l.id)
        ) {
          ids.push(l.id);
        }
      }
    }
    const children = resolveTree(n.children ?? [], layerList);
    if (!ids.length && !children.length) continue;
    const { include: _include, ...rest } = n;
    out.push({ ...rest, layers: ids, children });
  }
  return out;
}

/** Index from legacy portal ids (dataset / radio ids) to layer ids, for old permalinks. */
export function legacyIndex(config: Config): Map<string, string> {
  const m = new Map<string, string>();
  for (const l of config.layers.values()) if (l.legacyId) m.set(l.legacyId, l.id);
  return m;
}

/**
 * Whether the browser lets us read what is at this address: its pixels (crossOrigin="anonymous") or its data.
 * True for a host that app.json marks `cors: true`, and for a path on the site itself ("/tiles/…", "./…").
 */
export function isCorsHost(app: AppConfig, url: string): boolean {
  if (/^\.{0,2}\/(?!\/)/.test(url)) return true;
  try {
    return app.hosts[new URL(url.replace(/^\/\//, "https://")).host]?.cors === true;
  } catch {
    return false;
  }
}

/** Every layer id referenced by the tree, depth-first, in display order. */
export function treeLayerIds(nodes: LayerTreeNode[]): string[] {
  return nodes.flatMap((n) => [...(n.layers ?? []), ...treeLayerIds(n.children ?? [])]);
}
