// Turns the HTML in a KML description into markup that is safe to put in the page. DOMPurify does the work
// and is loaded on first use (`await import`), so it is not in the entry bundle. Only the tags and attributes
// below survive; every link is https, opens in a new tab with rel="noopener noreferrer", and images lazy-load
// without a referrer. Needs a DOM (a browser, or happy-dom in tests).
import type { DOMPurify } from "dompurify";

const TAGS: readonly string[] = [
  "table",
  "thead",
  "tbody",
  "tr",
  "td",
  "th",
  "br",
  "p",
  "small",
  "b",
  "i",
  "strong",
  "em",
  "sup",
  "sub",
  "a",
  "img",
  "span",
  "div",
  "ul",
  "ol",
  "li",
];
const ATTRS: readonly string[] = [
  "href",
  "title",
  "target",
  "src",
  "alt",
  "width",
  "height",
  "colspan",
  "rowspan",
];

/** The https URL for a link or image address, or null. A stray leading `$` (seen in one KML) is dropped; http is upgraded. */
export function safeUrl(raw: string): string | null {
  const s = raw.trim().replace(/^\$+/, "");
  if (!/^https?:\/\//i.test(s)) return null;
  try {
    const u = new URL(s);
    u.protocol = "https:";
    return u.href;
  } catch {
    return null;
  }
}

/** Descriptions with no markup are plain text: escape them and keep their line breaks. */
export function plainTextHtml(text: string): string {
  const esc = text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  return esc.replace(/\r?\n/g, "<br>");
}

/** Shared by the page: the library, loaded and set up once. The rules are the same for every portal. */
let purify: Promise<DOMPurify> | null = null;

function load(): Promise<DOMPurify> {
  purify ??= import("dompurify").then(({ default: DOMPurify }) => {
    if (!DOMPurify.isSupported) return DOMPurify;
    DOMPurify.addHook("afterSanitizeAttributes", (n) => {
      if (n.nodeType !== 1) return;
      const node = n as Element;
      const tag = node.tagName;
      if (tag === "A") {
        const href = safeUrl(node.getAttribute("href") ?? "");
        if (href) {
          node.setAttribute("href", href);
          node.setAttribute("target", "_blank");
          node.setAttribute("rel", "noopener noreferrer");
        } else {
          for (const a of ["href", "target", "rel"]) node.removeAttribute(a);
        }
      } else if (tag === "IMG") {
        const src = safeUrl(node.getAttribute("src") ?? "");
        // "Add to cart" buttons of the download tables do nothing here.
        if (!src || /plus_dl\.png$/i.test(src)) {
          node.remove();
          return;
        }
        node.setAttribute("src", src);
        node.setAttribute("alt", node.getAttribute("alt") ?? "");
        node.setAttribute("loading", "lazy");
        node.setAttribute("referrerpolicy", "no-referrer");
        node.removeAttribute("width");
        node.removeAttribute("height");
      } else {
        node.removeAttribute("target");
      }
    });
    return DOMPurify;
  });
  return purify;
}

/** Safe HTML for `raw` (a KML description). Plain text is escaped; markup is sanitised. */
export async function sanitizeHtml(raw: string): Promise<string> {
  if (!/<[a-z!/]/i.test(raw)) return plainTextHtml(raw);
  const p = await load();
  // Without a usable DOM DOMPurify returns its input untouched: show the markup as text instead.
  if (!p.isSupported) return plainTextHtml(raw);
  return p.sanitize(raw, {
    ALLOWED_TAGS: [...TAGS],
    ALLOWED_ATTR: [...ATTRS],
    ALLOW_DATA_ATTR: false,
    ALLOW_ARIA_ATTR: false,
  });
}
