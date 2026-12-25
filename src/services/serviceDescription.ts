// A replacement service's own words about its product, for the layer description. Two published forms:
// Worldview's layer text (an HTML fragment) and a STAC collection or product (JSON). The parsers are pure;
// `loadDescription` fetches, sanitises every piece of
// markup with services/sanitizeHtml and keeps successful answers for the session.
import type { ServiceDescription } from "../core/types";
import { reportedError } from "./errorReport";
import { plainTextHtml, sanitizeHtml } from "./sanitizeHtml";

export interface ParsedDescription {
  title?: string;
  /** Markup that is NOT yet safe to insert: sanitise it first. */
  html: string;
  facts: { label: string; value: string }[];
  links: { label: string; url: string }[];
  /** What the description says about coverage. */
  coverage: { start?: string; end?: string; extent?: [number, number, number, number] };
}

const str = (v: unknown): string => (typeof v === "string" ? v.trim() : "");
const day = (v: unknown): string | undefined => /^\d{4}-\d{2}-\d{2}/.exec(str(v))?.[0];
const obj = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" ? (v as Record<string, unknown>) : {};
const isWeb = (u: string) => /^https?:\/\//i.test(u);

function extentOf(v: unknown[]): [number, number, number, number] | undefined {
  const n = v.map((x) => (x === "" || x == null ? NaN : Number(x)));
  return n.length === 4 && n.every(Number.isFinite) ? (n as [number, number, number, number]) : undefined;
}

/** An answer for programs, not words for people. */
function isData(text: string): boolean {
  if (/^\s*<\?xml/i.test(text) || reportedError(text)) return true;
  if (!/^\s*[{[]/.test(text)) return false;
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

/**
 * Worldview's metadata text. Its server answers 200 with a whole "Page not found" page for a wrong path,
 * so anything that is a full document rather than a fragment is rejected, and so are JSON and an XML report.
 * Relative link and image addresses are resolved against `base`.
 */
export function parseWorldviewHtml(text: string, base: string): ParsedDescription {
  if (!text.trim() || /<!doctype|<html[\s>]|<title>|page not found/i.test(text) || isData(text))
    throw new Error(reportedError(text) ?? "not a description");
  const html = text.replace(
    /\b(href|src)\s*=\s*(["'])(.*?)\2/gi,
    (all, attr: string, q: string, value: string) => {
      if (!value || value.startsWith("#") || /^[a-z][a-z0-9+.-]*:/i.test(value)) return all;
      try {
        return `${attr}=${q}${new URL(value, base).href}${q}`;
      } catch {
        return all;
      }
    },
  );
  return { html, facts: [], links: [], coverage: {} };
}

/** Inline Markdown on already escaped text: links, bare addresses and bold. */
function inline(escaped: string): string {
  return escaped
    .replace(
      /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s<)]*[^\s<).,;:])/g,
      (_m, text: string | undefined, url: string | undefined, bare: string | undefined) =>
        `<a href="${url ?? bare}">${text ?? bare}</a>`,
    )
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
}

/** The light Markdown of STAC descriptions as paragraphs and lists. Any markup in the source is escaped. */
export function lightMarkdown(text: string): string {
  return text
    .split(/\n\s*\n/)
    .map((block) => {
      const lines = block
        .split("\n")
        .map((l) => l.trim())
        .filter(Boolean);
      if (!lines.length) return "";
      const item = /^[*-]\s+/;
      if (lines.every((l) => item.test(l)))
        return `<ul>${lines.map((l) => `<li>${inline(plainTextHtml(l.replace(item, "")))}</li>`).join("")}</ul>`;
      return `<p>${inline(plainTextHtml(lines.join("\n")))}</p>`;
    })
    .join("");
}

export function parseStac(json: unknown): ParsedDescription {
  const d = obj(json);
  const text = str(d.description);
  if (!text) throw new Error("no description");
  const out: ParsedDescription = { html: lightMarkdown(text), facts: [], links: [], coverage: {} };
  if (str(d.title)) out.title = str(d.title);
  const doi = str(d["sci:doi"]);
  if (doi) out.links.push({ label: `DOI ${doi}`, url: `https://doi.org/${doi}` });
  const licence = (Array.isArray(d.links) ? d.links : []).map(obj).find((l) => l.rel === "license");
  if (licence && isWeb(str(licence.href)))
    out.links.push({ label: str(licence.title) || "Licence", url: str(licence.href) });
  const extent = obj(d.extent);
  const first = (v: unknown): unknown[] => {
    const a = Array.isArray(v) ? (v[0] as unknown) : undefined;
    return Array.isArray(a) ? a : [];
  };
  const [start, end] = first(obj(extent.temporal).interval);
  if (day(start)) out.coverage.start = day(start);
  if (day(end)) out.coverage.end = day(end);
  const box = extentOf(first(obj(extent.spatial).bbox));
  if (box) out.coverage.extent = box;
  return out;
}

export function parseDescription(desc: ServiceDescription, body: string): ParsedDescription {
  if (desc.format === "worldview-html") return parseWorldviewHtml(body, desc.url);
  const json: unknown = JSON.parse(body);
  return parseStac(json);
}

/** Pure cache by address, shared by the page: a published description is the same whoever asks for it. */
const cache = new Map<string, ParsedDescription>();

/** The description with safe `html`. Rejects on any failure (not cached) or when `signal` aborts. */
export async function loadDescription(
  desc: ServiceDescription,
  signal?: AbortSignal,
  get: typeof fetch = fetch,
): Promise<ParsedDescription> {
  const key = `${desc.format} ${desc.url}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const res = await get(desc.url, { ...(signal ? { signal } : {}), referrerPolicy: "no-referrer" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const parsed = parseDescription(desc, await res.text());
  const safe = { ...parsed, html: await sanitizeHtml(parsed.html) };
  cache.set(key, safe);
  return safe;
}
