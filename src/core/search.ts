// Layer search for the drawer: every query word must match somewhere; title matches rank first.
import type { LayerConfig, LayerTreeNode } from "./types";

export function normalize(s: string): string {
  return s
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/<[^>]*>/g, " ")
    .toLowerCase();
}

/** Map layer id → titles of the tree groups that contain it, so "ocean color" finds its products. */
export function groupTitles(
  tree: LayerTreeNode[],
  parents: string[] = [],
  out = new Map<string, string[]>(),
) {
  for (const n of tree) {
    const path = [...parents, n.title];
    for (const id of n.layers ?? []) out.set(id, [...(out.get(id) ?? []), ...path]);
    groupTitles(n.children ?? [], path, out);
  }
  return out;
}

export function searchLayers(
  layers: Iterable<LayerConfig>,
  query: string,
  groups = new Map<string, string[]>(),
): LayerConfig[] {
  const words = normalize(query).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const scored: [number, LayerConfig][] = [];
  for (const l of layers) {
    const title = normalize(`${l.title} ${l.shortTitle ?? ""}`);
    const rest = normalize(
      [
        l.id,
        l.legacyId,
        l.group,
        ...(groups.get(l.id) ?? []),
        l.description,
        "layer" in l.source ? l.source.layer : "", // the data set's id at the service
        l.version && `v${l.version}`,
        l.dataType,
      ]
        .filter(Boolean)
        .join(" "),
    );
    let score = 0;
    let ok = true;
    for (const w of words) {
      if (title.includes(w)) score += 2;
      else if (rest.includes(w)) score += 1;
      else {
        ok = false;
        break;
      }
    }
    if (ok) scored.push([score + (l.status === "active" ? 0.5 : 0), l]);
  }
  return scored.sort((a, b) => b[0] - a[0] || a[1].title.localeCompare(b[1].title)).map(([, l]) => l);
}
