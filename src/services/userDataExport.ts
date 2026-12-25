// Export of everything in My data as GeoJSON or KML. Pure: takes plain layer data, returns text.
import type { UserFeature, UserFeatureCollection, Position } from "./userData";
import { displayValue } from "./userData";

export interface ExportLayer {
  title: string;
  data: UserFeatureCollection;
  /** Colour (#rrggbb) for drawn features, used for the KML styles. */
  colors?: Record<string, string>;
}

export function toGeoJson(layers: ExportLayer[]): string {
  const features = layers.flatMap((l) =>
    l.data.features.map((f) => ({ ...f, properties: { ...(f.properties ?? {}), layer: l.title } })),
  );
  return JSON.stringify({ type: "FeatureCollection", features }, null, 2);
}

const esc = (s: string) =>
  s.replace(
    /[<>&"']/g,
    (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" })[c] as string,
  );
const pos = (p: Position) => `${p[0]},${p[1]}`;
const ring = (r: Position[]) => `<coordinates>${r.map(pos).join(" ")}</coordinates>`;

function geometryKml(g: NonNullable<UserFeature["geometry"]>): string {
  switch (g.type) {
    case "Point":
      return `<Point><coordinates>${pos(g.coordinates)}</coordinates></Point>`;
    case "LineString":
      return `<LineString>${ring(g.coordinates)}</LineString>`;
    case "Polygon":
      return polygonKml(g.coordinates);
    case "MultiPoint":
      return `<MultiGeometry>${g.coordinates.map((c) => `<Point><coordinates>${pos(c)}</coordinates></Point>`).join("")}</MultiGeometry>`;
    case "MultiLineString":
      return `<MultiGeometry>${g.coordinates.map((c) => `<LineString>${ring(c)}</LineString>`).join("")}</MultiGeometry>`;
    case "MultiPolygon":
      return `<MultiGeometry>${g.coordinates.map(polygonKml).join("")}</MultiGeometry>`;
  }
}
function polygonKml(rings: Position[][]): string {
  const [outer, ...inner] = rings;
  return `<Polygon><outerBoundaryIs><LinearRing>${ring(outer ?? [])}</LinearRing></outerBoundaryIs>${inner
    .map((r) => `<innerBoundaryIs><LinearRing>${ring(r)}</LinearRing></innerBoundaryIs>`)
    .join("")}</Polygon>`;
}

/** KML colour is aabbggrr. */
export function kmlColor(hex: string, alpha = "ff"): string {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  return m ? `${alpha}${m[3]}${m[2]}${m[1]}`.toLowerCase() : `${alpha}ffffff`;
}

const NAME_KEYS: readonly string[] = ["name", "title", "label", "id"];
export function featureName(f: UserFeature, fallback: string): string {
  const props = f.properties ?? {};
  for (const k of NAME_KEYS) {
    const key = Object.keys(props).find((p) => p.toLowerCase() === k);
    const v = key ? displayValue(props[key]).trim() : "";
    if (v) return v;
  }
  return fallback;
}

/** `site` names the document: "Map Portal My data". */
export function toKml(layers: ExportLayer[], site: string): string {
  const folders = layers.map((l) => {
    const marks = l.data.features.map((f, i) => {
      if (!f.geometry) return "";
      const props = f.properties ?? {};
      const colour = typeof props["color"] === "string" ? props["color"] : null;
      const style = colour
        ? `<Style><IconStyle><color>${kmlColor(colour)}</color></IconStyle><LineStyle><color>${kmlColor(colour)}</color><width>3</width></LineStyle></Style>`
        : "";
      const data = Object.entries(props)
        .filter(([, v]) => v !== null && v !== undefined && typeof v !== "object")
        .map(([k, v]) => `<Data name="${esc(k)}"><value>${esc(displayValue(v))}</value></Data>`)
        .join("");
      return `<Placemark><name>${esc(featureName(f, `${l.title} ${i + 1}`))}</name>${style}${
        data ? `<ExtendedData>${data}</ExtendedData>` : ""
      }${geometryKml(f.geometry)}</Placemark>`;
    });
    return `<Folder><name>${esc(l.title)}</name>${marks.join("")}</Folder>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>${esc(`${site} My data`)}</name>${folders.join("")}</Document></kml>\n`;
}

/** "Map Portal" gives map-portal-my-data-20261214.geojson. */
export function exportFileName(site: string, ext: "geojson" | "kml", now: Date): string {
  const d = now.toISOString().slice(0, 10).replace(/-/g, "");
  const slug = site
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `${slug ? `${slug}-` : ""}my-data-${d}.${ext}`;
}
