// What the tests here ask of the page itself. Each function runs in the browser, so it holds all that it needs.
import type { Page } from "@playwright/test";
import type { Box } from "./pixels";

export interface Mark extends Box {
  /** Where it is and what it says, for the message of a failure. */
  name: string;
  /** The least contrast that WCAG 2.1 AA asks for. */
  least: number;
}

/**
 * The page without its writing and icons, or without focus rings, so that what lies behind them can be measured.
 * "" puts them back.
 */
export const strip = (page: Page, what: "" | "ink" | "rings") =>
  page.evaluate((hide) => {
    const RULES = {
      "": "",
      ink: `*, *::before, *::after, *::placeholder { -webkit-text-fill-color: transparent !important;
              text-decoration-color: transparent !important; text-shadow: none !important; caret-color: transparent !important; }
            svg, input:is([type="checkbox"], [type="radio"], [type="range"]) { visibility: hidden !important; }`,
      rings: "* { outline-color: transparent !important; } .mp-map::after { visibility: hidden !important; }",
    };
    const w = window as unknown as { __strip?: CSSStyleSheet };
    const sheet = (w.__strip ??= new CSSStyleSheet());
    sheet.replaceSync(RULES[hide]);
    const dress = (root: Document | ShadowRoot) => {
      if (!root.adoptedStyleSheets.includes(sheet))
        root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
      for (const el of root.querySelectorAll("*")) if (el.shadowRoot) dress(el.shadowRoot);
    };
    dress(document);
  }, what);

/**
 * Everything looks as it does under the pointer, all at once: what is written on a row that is pointed at has to stay
 * readable too. It stays so until the page is loaded again.
 */
export const hoverAll = (page: Page) =>
  page.evaluate(() => {
    const copies = new Map<CSSStyleSheet, CSSStyleSheet>();
    const hovered = (sheet: CSSStyleSheet) => {
      const text = [...sheet.cssRules].map((rule) => rule.cssText).join("\n");
      if (!text.includes(":hover")) return sheet;
      const copy = copies.get(sheet) ?? new CSSStyleSheet();
      copies.set(sheet, copy);
      copy.replaceSync(text.replaceAll(":hover", ":not(.never)")); // as specific as it was
      return copy;
    };
    document.adoptedStyleSheets = [...document.styleSheets].map(hovered).filter((s) => !s.ownerNode);
    const walk = (root: ParentNode) => {
      for (const { shadowRoot } of root.querySelectorAll("*")) {
        if (!shadowRoot) continue;
        shadowRoot.adoptedStyleSheets = shadowRoot.adoptedStyleSheets.map(hovered);
        walk(shadowRoot);
      }
    };
    walk(document);
    return copies.size;
  });

/** Every line of text, icon, checkbox, radio button and slider that is on screen, but for those of disabled controls, which WCAG leaves out. */
export const marks = (page: Page): Promise<Mark[]> =>
  page.evaluate(() => {
    const out: Mark[] = [];
    const deep = (x: number, y: number) => {
      let el = document.elementFromPoint(x, y);
      while (el?.shadowRoot) {
        const inner: Element | null = el.shadowRoot.elementFromPoint(x, y);
        if (!inner || inner === el) break;
        el = inner;
      }
      return el;
    };
    const parent = (n: Node): Node | null => n.parentNode ?? (n as ShadowRoot).host ?? null;
    /** Nothing lies on it, at either end or in the middle: a menu that is open may cut a line in half. */
    const onTop = (el: Element, r: DOMRect) => {
      if (getComputedStyle(el).pointerEvents === "none") return true;
      return [r.left + 1, r.left + r.width / 2, r.right - 1].every((x) => {
        const hit = deep(x, r.top + r.height / 2);
        for (let n: Node | null = hit; n; n = parent(n)) if (n === el) return true;
        return Boolean(hit && el.contains(hit));
      });
    };
    const host = (el: Element) => (el.getRootNode() as Partial<ShadowRoot>).host?.localName ?? "page";
    /** The line at the edge of what scrolls, where there is more: that edge lies on it. Of a line that is only clipped, a quarter may be missing. */
    const scrolledOut = (el: Element, r: DOMRect) => {
      let [top, bottom] = [r.top, r.bottom];
      for (let n: Node | null = el; n; n = parent(n)) {
        const flow = n instanceof Element ? getComputedStyle(n).overflowY : "visible";
        if (flow === "visible") continue;
        const b = (n as Element).getBoundingClientRect();
        if (/auto|scroll/.test(flow)) {
          const { scrollTop, scrollHeight, clientHeight } = n as Element;
          const above = scrollTop > 1 ? 2 : -1;
          const below = scrollHeight - clientHeight - scrollTop > 1 ? 2 : -1;
          if (r.top < b.top + above || r.bottom > b.bottom - below) return true;
        }
        [top, bottom] = [Math.max(top, b.top), Math.min(bottom, b.bottom)];
      }
      return bottom - top < r.height * 0.75;
    };
    const add = (el: Element, r: DOMRect, what: string, least: number) => {
      if (r.width < 2 || r.height < 2 || r.bottom < 0 || r.right < 0) return;
      if (r.top > innerHeight || r.left > innerWidth || scrolledOut(el, r) || !onTop(el, r)) return;
      out.push({ name: `${host(el)}: ${what}`, least, x: r.x, y: r.y, width: r.width, height: r.height });
    };
    const walk = (root: ParentNode) => {
      for (const el of root.querySelectorAll<HTMLElement>("*")) {
        if (el.shadowRoot) walk(el.shadowRoot);
        if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
        if (el.closest(":disabled, [aria-disabled=true], option, script, style")) continue;
        const style = getComputedStyle(el);
        const size = parseFloat(style.fontSize);
        const large = size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700);
        if (el.matches("svg"))
          add(el, el.getBoundingClientRect(), `icon in ${el.parentElement?.className ?? ""}`, 3);
        else if (el.matches("[type=checkbox], [type=radio]"))
          add(
            el,
            el.getBoundingClientRect(),
            `${el.getAttribute("type")} ${el.parentElement?.textContent?.trim().slice(0, 30)}`,
            3,
          );
        else if (el.matches("[type=range]")) {
          // The thumb (16 px in Chromium), and the part of the track before it.
          const { min, max, value } = el as HTMLInputElement;
          const r = el.getBoundingClientRect();
          const part = (Number(value) - Number(min || 0)) / (Number(max || 100) - Number(min || 0));
          const thumb = r.left + 8 + part * (r.width - 16);
          const middle = r.top + r.height / 2;
          const label = el.getAttribute("aria-label") ?? el.id;
          add(el, new DOMRect(thumb - 6, middle - 6, 12, 12), `thumb of slider ${label}`, 3);
          if (thumb - 10 > r.left + 8)
            add(
              el,
              new DOMRect(r.left + 2, middle - 2, thumb - r.left - 12, 4),
              `track of slider ${label}`,
              3,
            );
        } else if (el.matches("select, input:not([type=range], [type=color])"))
          add(el, el.getBoundingClientRect(), `<${el.localName}> ${el.id}`, large ? 3 : 4.5);
        else
          for (const node of el.childNodes) {
            if (node.nodeType !== Node.TEXT_NODE || !node.textContent?.trim()) continue;
            const range = document.createRange();
            range.selectNodeContents(node);
            for (const r of range.getClientRects())
              add(el, r, `"${node.textContent.trim().slice(0, 40)}"`, large ? 3 : 4.5);
          }
      }
    };
    walk(document);
    return out;
  });

export interface Control extends Box {
  name: string;
  /** What lies on top of its middle, if it is something else. */
  coveredBy: string | null;
  /** How far it sticks out of the portal, in px. */
  outside: number;
  /** Why it cannot even be scrolled into view, if so. */
  lost: string | null;
}

/** Every button, link and field that is drawn, what covers it, and whether it can be brought into view if it is not. */
export const controls = (page: Page): Promise<Control[]> =>
  page.evaluate(() => {
    const parent = (n: Node): Element | null => {
      const slot = (n as Element).assignedSlot;
      if (slot) return slot;
      const p = n.parentNode;
      return p instanceof ShadowRoot ? p.host : p instanceof Element ? p : null;
    };
    const label = (el: Element) =>
      `${(el.getRootNode() as Partial<ShadowRoot>).host?.localName ?? "map"} ${el.localName} "${(
        el.getAttribute("aria-label") ??
        el.textContent ??
        ""
      )
        .trim()
        .replace(/\s+/g, " ")
        .slice(0, 40)}"`;
    const deep = (x: number, y: number) => {
      let el = document.elementFromPoint(x, y);
      while (el?.shadowRoot) {
        const inner: Element | null = el.shadowRoot.elementFromPoint(x, y);
        if (!inner || inner === el) break;
        el = inner;
      }
      return el;
    };
    const portal = document.querySelector(".mp-portal")!.getBoundingClientRect();
    const out: Control[] = [];
    const walk = (root: ParentNode) => {
      for (const el of root.querySelectorAll<HTMLElement>("*")) {
        if (el.shadowRoot) walk(el.shadowRoot);
        if (!el.matches("button, a[href], input, select, textarea, summary, [role=button]")) continue;
        if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
        const r = el.getBoundingClientRect();
        if (r.width < 2 || r.height < 2) continue;
        // The part of it that the boxes round it let through, and the part of the nearest box that scrolls.
        let [x0, y0, x1, y1] = [r.left, r.top, r.right, r.bottom];
        let view: { top: number; bottom: number } | null = null;
        let lost: string | null = null;
        for (let p = parent(el); p; p = parent(p)) {
          const { overflowX, overflowY, position } = getComputedStyle(p);
          const b = p.getBoundingClientRect();
          if (overflowX !== "visible") [x0, x1] = [Math.max(x0, b.left), Math.min(x1, b.right)];
          if (overflowY !== "visible") {
            const cut = y1 - y0 > 1 && Math.min(y1, b.bottom) - Math.max(y0, b.top) < (y1 - y0) * 0.75;
            const scrolls = /auto|scroll/.test(overflowY);
            if (cut && !scrolls && !view) lost = `cut off by ${p.className || p.localName}`;
            [y0, y1] = [Math.max(y0, b.top), Math.min(y1, b.bottom)];
            if (view) view = { top: Math.max(view.top, b.top), bottom: Math.min(view.bottom, b.bottom) };
            else if (scrolls) view = { top: b.top, bottom: b.bottom };
          }
          if (position === "fixed") break;
        }
        // Scrolled to, it has to be seen in what scrolls: all of it, or as much as a finger takes.
        if (view && view.bottom - view.top < Math.min(r.height, 44) - 1)
          lost = `in a slit of ${Math.round(view.bottom - view.top)}px`;
        if (lost)
          out.push({ name: label(el), coveredBy: null, outside: 0, lost, x: 0, y: 0, width: 0, height: 0 });
        if (lost || (x1 - x0) * (y1 - y0) < r.width * r.height * 0.75) continue; // scrolled out of view
        const [x, y] = [(x0 + x1) / 2, (y0 + y1) / 2];
        const hit = deep(x, y);
        let covered = true;
        for (let n: Node | null = hit; n && covered; n = parent(n)) covered = n !== el;
        // In a narrow portal the icons scroll under a chevron that says so (small-screens.spec.ts).
        if (covered && hit?.closest("[data-rail-more]") && el.closest(".rail")) continue;
        // The label of a field may be what is hit.
        if (covered && hit?.closest("label")?.contains(el)) covered = false;
        out.push({
          name: label(el),
          lost,
          coveredBy: covered ? (hit ? label(hit) : "nothing") : null,
          outside: Math.round(
            Math.max(
              0,
              portal.left - r.left,
              portal.top - r.top,
              r.right - portal.right,
              r.bottom - portal.bottom,
            ),
          ),
          x: x0,
          y: y0,
          width: x1 - x0,
          height: y1 - y0,
        });
      }
    };
    walk(document);
    return out;
  });

/** Surfaces that scroll themselves: their glass would scroll away from under what is on it. */
export const scrollingGlass = (page: Page): Promise<string[]> =>
  page.evaluate(() => {
    const out: string[] = [];
    const walk = (root: ParentNode) => {
      for (const el of root.querySelectorAll<HTMLElement>("*")) {
        if (el.shadowRoot) walk(el.shadowRoot);
        if (!el.matches(".glass") || getComputedStyle(el).overflowY === "visible") continue;
        if (el.scrollHeight > el.clientHeight + 1) out.push(el.className);
      }
    };
    walk(document);
    return out;
  });

/** What is left of an element's box inside everything around it that scrolls. */
const inView = (el: Element): Box => {
  const own = el.getBoundingClientRect();
  let { left, top, right, bottom } = own;
  for (let n: Node | null = el.parentNode; n; n = n.parentNode ?? (n as ShadowRoot).host ?? null) {
    if (!(n instanceof Element) || getComputedStyle(n).overflowY === "visible") continue;
    const b = n.getBoundingClientRect();
    [left, right] = [Math.max(left, b.left), Math.min(right, b.right)];
    [top, bottom] = [Math.max(top, b.top), Math.min(bottom, b.bottom)];
  }
  return { x: left, y: top, width: right - left, height: bottom - top };
};

/** What floats on the map, by selector: each one's box, if it is on screen. */
export const boxes = async (page: Page, selectors: readonly string[]): Promise<Record<string, Box>> => {
  const out: Record<string, Box> = {};
  for (const selector of selectors) {
    const all = await page.locator(selector).all();
    for (const [i, el] of all.entries()) {
      const box = (await el.isVisible()) ? await el.evaluate(inView) : null;
      if (box && box.width > 1 && box.height > 1)
        out[all.length > 1 ? `${selector} (${i + 1})` : selector] = box;
    }
  }
  return out;
};
