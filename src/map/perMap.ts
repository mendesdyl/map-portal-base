// One set of tools per map, made on first use and kept on the map itself, so it goes when the map goes.
import type OlMap from "ol/Map";

export function perMap<T>(map: OlMap, key: string, make: () => T): T {
  const known = map.get(key) as T | undefined;
  if (known) return known;
  const made = make();
  map.set(key, made, true);
  return made;
}
