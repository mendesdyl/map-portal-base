// The errors that services send with a status that says all is well: JSON from most, an XML report from map
// services. Pure, and without the DOM, so that it also runs in Node.

const MAX_LENGTH = 200;
const words = (v: unknown): string =>
  typeof v === "string" || typeof v === "number"
    ? String(v).replace(/\s+/g, " ").trim().slice(0, MAX_LENGTH)
    : "";

/** The service's own words when `json` reports an error, else null. */
export function jsonError(json: unknown): string | null {
  if (!json || typeof json !== "object") return null;
  const { error, status, messages } = json as Record<string, unknown>;
  if (error) {
    const { message, code } = Object(error) as { message?: unknown; code?: unknown };
    return words(error) || words(message) || words(code) || "the service reported an error";
  }
  if (status !== "error") return null;
  return words(Array.isArray(messages) ? messages[0] : messages) || "the service reported an error";
}

const XML_REPORT = /<(?:\w+:)?(ServiceException|ExceptionText)\b[^>]*>([\s\S]*?)<\/(?:\w+:)?\1>/;

/** The same for the text of an answer that should have been something else, in JSON or XML. */
export function reportedError(text: string): string | null {
  if (/^\s*\{/.test(text)) {
    try {
      return jsonError(JSON.parse(text));
    } catch {
      return null;
    }
  }
  const said = XML_REPORT.exec(text)?.[2];
  if (said === undefined) return null;
  return words(said.replace(/<!\[CDATA\[|\]\]>/g, "")) || "the service reported an error";
}

/**
 * What `read` makes of each entry of a list that a service sent; null leaves an entry out. An empty list is an
 * answer: there is nothing. Something else than a list, or a list of which nothing can be read, is a failure.
 */
export function readList<T>(list: unknown, read: (entry: unknown) => T | null, what: string): T[] {
  if (!Array.isArray(list)) throw new Error(`not a list of ${what}`);
  const out = list.map(read).filter((entry) => entry !== null);
  if (list.length && !out.length) throw new Error(`none of the ${what} can be read`);
  return out;
}

type MaybeFeature = { geometry?: { type?: unknown } | null } | null;
const hasPlace = (feature: unknown): true | null => ((feature as MaybeFeature)?.geometry?.type ? true : null);
/** `geometry: null` is how GeoJSON says that a feature has no place (RFC 7946, 3.2). */
const saysNoPlace = (feature: unknown) => (feature as MaybeFeature)?.geometry === null;

/**
 * Throws for an error report and for JSON that is not GeoJSON. OpenLayers does not: it takes any object for a
 * feature without a place, and `features` of the wrong kind for an empty list.
 */
export function checkGeoJson(json: unknown): void {
  const error = jsonError(json);
  if (error) throw new Error(error);
  const { type, features } = Object(json) as { type?: unknown; features?: unknown };
  if (typeof type !== "string") throw new Error("not a GeoJSON file");
  const one = type === "Feature" ? json : { geometry: json };
  const list = type === "FeatureCollection" ? features : [one];
  if (Array.isArray(list) && list.every(saysNoPlace)) return;
  readList(list, hasPlace, "features");
}
