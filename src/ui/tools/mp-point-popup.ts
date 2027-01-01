// "What is here?" Click the map (or press Enter on the focused map for the map centre): every visible layer's
// identify providers are asked (map/identify.ts), and a small popup shows what they found, plus lat/lon.
// Values (gridded layers) are rows with units and the service that answered. Features (KML placemarks, ArcGIS
// features, snapshot points) get a section, in draw order: name, fields, a live reading, the layer's HTML
// description (sanitised) and links, laid out by its `popup` config (services/featurePopup.ts).
// Every service asked is accounted for above the pages while the box is open: still being checked, nothing here,
// or no answer and why. A service that is slow or down so never reads as "nothing here", nor does a layer that is
// still loading its features, or could not.
// The box shows one page at a time: every feature card is a page (layers in draw order, top first), and all the
// gridded rows together are the last page, "Values". With more than one page the header has a stepper
// (previous / "2 of 5" / next, also Left/Right while focus is in the box). The page's feature is outlined on the map.
// Esc or the close button closes it and gives focus back to the map. On phones it is a bottom sheet.
import { css, html, nothing, type PropertyValues } from "lit";
import { unsafeHTML } from "lit/directives/unsafe-html.js";
import { MpElement } from "../base";
import type { Answer } from "../../core/answer";
import { resolveFeaturePopup } from "../../core/ui";
import type { LayerConfig, LayerInstance, LonLat, PopupConfig, When } from "../../core/types";
import { drawnFeatures, inZoomRange, type HitFeature } from "../../map/featureHits";
import {
  ask,
  providersFor,
  type FeatureAnswer,
  type FeatureProvider,
  type IdentifyRequest,
  type PointValue,
  type ValueProvider,
} from "../../map/identify";
import { pointQuery, type PointEvent, type PointQuery } from "../../map/pointQuery";
import { userDataTools } from "../../map/userData";
import { formatValue } from "../../map/pointValue";
import { whenText } from "../../time/window";
import { serviceOf, sourceUrl } from "../../core/sourceChain";
import { timeTemplate } from "../../core/steps";
import { silenceLimit, whyNoAnswer } from "../../services/request";
import { applyKey, NoKey } from "../../services/serviceKeys";
import { fetchLive } from "../../services/featureLive";
import { DEFAULT_TITLE, effectivePopup, resolveCard, type FeatureCard } from "../../services/featurePopup";
import { plainTextHtml, sanitizeHtml } from "../../services/sanitizeHtml";
import { formatCoord } from "../../services/dataAccess";
import { icon } from "../icons";
import type { Geometry } from "ol/geom";
import {
  accountFor,
  currentPageIndex,
  pageCount,
  pageKey,
  popupPages,
  stepForKey,
  type PopupPage,
} from "./popupPages";
import { renderUnits, unitStyles } from "../tooltip";

type Row = {
  /** The layer and the provider: a layer can have more than one answer. */
  key: string;
  uid: string;
  /** Position in draw order, top of the map first (shared with the feature sections). */
  order: number;
  title: string;
  /** What the value is for; empty for a layer without time. */
  when: string;
  units: string;
  state: "loading" | "value" | "nodata" | "failed";
  /** The value, or why there is none. */
  text?: string;
  /** The service that answers. */
  from: string;
  /** Class interval of an approximate value. */
  interval?: string;
};

/** A feature card as shown: the resolved card plus what arrives later. */
type Card = FeatureCard & {
  /** Sanitised description markup; the description is not shown until this is set. */
  descHtml?: string;
  /** Undefined when no live reading is configured. */
  liveState?: "loading" | Answer<string>;
};

/** One layer's features at the click, from one provider. */
type Section = {
  /** The layer and the provider. */
  uid: string;
  layer: string;
  order: number;
  title: string;
  /** What it was asked about; empty for a layer without time. */
  when: string;
  state: "loading" | "ready" | "none" | "failed" | "unknown";
  /** Why there is no answer. */
  reason?: string;
  cards: Card[];
};

/** A provider asked about a layer. */
type Asked<P> = {
  provider: P;
  request: IdentifyRequest;
  order: number;
  key: string;
  /** For a layer without a `popup` config: what to show of a feature. */
  popup?: (f: HitFeature) => PopupConfig;
};

/** The user's own layers have no config to choose from their fields, so all are shown. */
const allFields = (f: HitFeature): PopupConfig => ({
  title: DEFAULT_TITLE,
  fields: Object.keys(f.props).map((field) => ({ field, label: field })),
});

/** Hemisphere-suffixed coordinates, e.g. "36.5°N, 70.1234°W". */
export function coordLabel(lon: number, lat: number): string {
  return `${formatCoord(Math.abs(lat))}°${lat < 0 ? "S" : "N"}, ${formatCoord(Math.abs(lon))}°${lon < 0 ? "W" : "E"}`;
}

/** Who answered: the configured service, else the host. Empty for a path on this site. */
function serviceName(config: Parameters<typeof serviceOf>[0], cfg: LayerConfig): string {
  const s = serviceOf(config, cfg);
  if (s) return s.shortName ?? s.name;
  try {
    return new URL(sourceUrl(cfg.source) ?? "").host;
  } catch {
    return "";
  }
}

const askedAbout = (cfg: LayerConfig, when: When) => (timeTemplate(cfg.source) ? whenText(when) : "");

export class MpPointPopup extends MpElement {
  static override properties = {
    ...MpElement.properties,
    point: { state: true },
    rows: { state: true },
    sections: { state: true },
    pos: { state: true },
    pageKey: { state: true },
  };
  declare point: LonLat | null;
  declare rows: Row[];
  declare sections: Section[];
  declare pos: { x: number; y: number } | null;
  /** Key of the page on show (null until the box opens). Tracked by key so late pages do not move the user. */
  declare pageKey: string | null;

  constructor() {
    super();
    this.point = null;
    this.rows = [];
    this.sections = [];
    this.pos = null;
    this.pageKey = null;
  }

  // The popup reads state only when it opens; later window or layer changes are not followed.
  protected override watches(): boolean {
    return false;
  }

  private q: PointQuery | null = null;
  private abort: AbortController | null = null;
  private onMove = () => this.place();
  private pages: PopupPage[] = [];
  private pageIdx = 0;
  /** Map geometry of the feature behind a page (see `pageKey()`); query results have none. */
  private geoms = new Map<string, Geometry | null>();
  private hlKey: string | null = null;

  protected override willUpdate(changed: PropertyValues): void {
    super.willUpdate(changed);
    this.pages = popupPages(this.rows.length, this.sections);
    this.pageIdx = Math.max(0, currentPageIndex(this.pages, this.pageKey, this.pageIdx));
    const cur = this.pages[this.pageIdx];
    if (cur && cur.key !== this.pageKey) this.pageKey = cur.key;
  }

  protected override updated(_changed: PropertyValues): void {
    // Every update: a page change resizes the box.
    this.place();
    const cur = this.point ? this.pages[this.pageIdx] : undefined;
    const hl = cur?.kind === "feature" ? cur.key : null;
    if (hl !== this.hlKey) {
      this.hlKey = hl;
      this.q?.setHighlight(
        cur?.kind === "feature" ? (this.geoms.get(pageKey(cur.uid, cur.cardKey)) ?? null) : null,
      );
    }
  }

  protected override follow() {
    const { map } = this.ctx.map;
    const q = (this.q = pointQuery(this.ctx.map));
    map.on("postrender", this.onMove);
    if (this.point) document.addEventListener("keydown", this.onKey, true);
    return [
      q.onPoint((e) => void this.open(e)),
      () => map.un("postrender", this.onMove),
      () => document.removeEventListener("keydown", this.onKey, true),
    ];
  }

  private onKey = (e: KeyboardEvent) => {
    if (!this.point) return;
    if (e.key === "Escape") {
      if (!this.ctx.scope.hears(e)) return;
      e.stopPropagation();
      e.preventDefault();
      this.close(true);
      return;
    }
    const path = e.composedPath();
    if (!path.includes(this)) return;
    const t = path[0];
    const typing =
      t instanceof HTMLElement && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable);
    const d = stepForKey(e, typing);
    if (d === 0 || this.pages.length < 2) return;
    e.stopPropagation();
    e.preventDefault();
    this.step(d);
  };

  /** One page back or on; stays put at the ends. */
  private step(d: -1 | 1): void {
    const next = this.pages[this.pageIdx + d];
    if (next) this.pageKey = next.key;
  }

  close(refocus: boolean): void {
    this.abort?.abort();
    this.point = null;
    this.rows = [];
    this.sections = [];
    this.pageKey = null;
    this.pageIdx = 0;
    this.geoms = new Map();
    this.q?.setMarker("value", null);
    this.q?.setHighlight(null);
    this.hlKey = null;
    document.removeEventListener("keydown", this.onKey, true);
    if (refocus) this.ctx.map.map.getTargetElement()?.focus();
  }

  /** Every provider that applies to a visible layer, top layer first. */
  private asked(e: PointEvent, signal: AbortSignal) {
    const { config, store, registry, active, map } = this.ctx;
    const state = store.get();
    const values: Asked<ValueProvider>[] = [];
    const features: Asked<FeatureProvider>[] = [];
    const requestOf = (cfg: LayerConfig, inst: LayerInstance): IdentifyRequest => ({
      app: config.app,
      cfg,
      inst,
      when: active.shown(cfg, inst, state),
      lonLat: e.lonLat,
      pixel: e.pixel,
      resolution: e.resolution,
      map: map.map,
      signal,
      keyed: (url) => this.keyed(cfg, url),
    });
    let order = 0;
    // The user's own layers lie on top. A click on one of their features never gets here (see map/pointQuery.ts), but
    // one that is still loading, or could not, must be named like any other.
    for (const { cfg, inst } of userDataTools(map)?.readFromServices() ?? [])
      features.push({
        provider: drawnFeatures,
        request: requestOf(cfg, inst),
        order: order++,
        key: inst.uid,
        popup: allFields,
      });
    for (const inst of [...state.layers].reverse()) {
      const own = config.layers.get(inst.id);
      if (!own || !inst.visible) continue;
      // As drawn now: a layer may have moved to a replacement service.
      const cfg = active.cfgFor(own, inst);
      const request = requestOf(cfg, inst);
      for (const provider of providersFor(registry.identify(), cfg, registry.traits(cfg.source.type))) {
        if (provider === drawnFeatures && !inZoomRange(map.map, inst.uid)) continue;
        const key = `${inst.uid}/${provider.id}`;
        if (provider.gives === "value") values.push({ provider, request, order, key });
        else features.push({ provider, request, order, key });
      }
      order++;
    }
    return { values, features };
  }

  private keyed(cfg: LayerConfig, url: string): string {
    const service = serviceOf(this.ctx.config, cfg);
    if (!service?.key) return url;
    const key = this.ctx.keys.get(service.id);
    if (!key) throw new NoKey();
    return applyKey(url, service, key);
  }

  /**
   * Ask about the point of `e`: one row per value and one section per provider of features. It opens at once when
   * a value is on its way or something is known already. With only services to go on it opens with the first one
   * that has something to say, or after `queryWaitMs` with those still being checked; when all say before that
   * that there is nothing, it stays closed. It closes again when in the end nobody knows whether there is something.
   */
  async open(e: PointEvent): Promise<void> {
    const { config, scope } = this.ctx;
    const abort = new AbortController();
    // Not when it leaves the page: a portal that is moved goes on, with this box and what it still asks.
    scope.signal.addEventListener("abort", () => abort.abort(), { once: true, signal: abort.signal });
    const { values, features } = this.asked(e, abort.signal);
    const limitMs = silenceLimit(config.app);
    const geoms = new Map<string, Geometry | null>();
    const late: { asked: Asked<FeatureProvider>; answer: Promise<FeatureAnswer> }[] = [];
    const sections = features.map((asked) => {
      const answer = ask(asked.provider, asked.request, limitMs);
      if (!(answer instanceof Promise)) return this.section(asked, answer, geoms);
      late.push({ asked, answer });
      return this.emptySection(asked, "loading");
    });
    const saysSomething = (s: Section) => s.state === "ready" || s.state === "failed";
    const atOnce = values.length > 0 || sections.some(saysSomething);
    // Nothing here, or nothing yet: the old popup would sit at the wrong place.
    if (!atOnce && this.point) this.close(false);
    this.abort?.abort();
    this.abort = abort;
    if (!atOnce && !late.length) return;
    const rows = values.map(({ request: { cfg, inst, when }, order, key }): Row => ({
      key,
      uid: inst.uid,
      order,
      title: cfg.shortTitle ?? cfg.title,
      when: askedAbout(cfg, when),
      units: cfg.style?.units ?? "",
      from: serviceName(config, cfg),
      state: "loading",
    }));
    this.sections = sections;
    let opened = false;
    const show = () => {
      opened = true;
      this.rows = rows;
      this.geoms = geoms;
      this.hlKey = null;
      this.pageKey = null;
      this.pageIdx = 0;
      this.point = e.lonLat;
      this.q?.setMarker("value", e.lonLat);
      document.addEventListener("keydown", this.onKey, true);
      void this.updateComplete.then(() => this.renderRoot.querySelector<HTMLElement>(".popup")?.focus());
    };
    const enrich = (s: Section) => s.cards.forEach((card) => this.enrich(s.uid, card, abort.signal, limitMs));
    if (atOnce) show();
    sections.forEach(enrich);

    const timer = setTimeout(() => {
      if (!opened) show();
    }, resolveFeaturePopup(config.app).queryWaitMs);
    abort.signal.addEventListener("abort", () => clearTimeout(timer), { once: true });
    await Promise.all([
      ...values.map(async ({ provider, request, key }) => {
        const answer = await ask(provider, request, limitMs);
        if (abort.signal.aborted) return;
        this.rows = this.rows.map((x) => (x.key === key ? { ...x, ...this.valueText(answer) } : x));
      }),
      ...late.map(async ({ asked, answer }) => {
        const section = this.section(asked, await answer, geoms);
        if (abort.signal.aborted) return;
        this.sections = this.sections.map((x) => (x.uid === section.uid ? section : x));
        if (!opened && saysSomething(section)) show();
        enrich(section);
      }),
    ]);
    clearTimeout(timer);
    // It opened to say who was being checked, and nobody knows: a box with only a heading says nothing.
    const empty = !this.rows.length && this.sections.every((s) => s.state === "unknown");
    if (opened && empty && !abort.signal.aborted) this.close(Boolean(this.shadowRoot?.activeElement));
  }

  private emptySection(
    { request: { cfg, inst, when }, order, key }: Asked<FeatureProvider>,
    state: Section["state"],
    reason?: string,
  ): Section {
    const title = cfg.shortTitle ?? cfg.title;
    const about = askedAbout(cfg, when);
    return {
      uid: key,
      layer: inst.uid,
      order,
      title,
      when: about,
      state,
      cards: [],
      ...(reason ? { reason } : {}),
    };
  }

  /** What an answer shows. Remembers where the features are. An answer that makes no sense is a failure. */
  private section(
    asked: Asked<FeatureProvider>,
    answer: FeatureAnswer,
    geoms: Map<string, Geometry | null>,
  ): Section {
    try {
      if (answer.kind === "none" || answer.kind === "unknown") return this.emptySection(asked, answer.kind);
      if (answer.kind === "failed") return this.emptySection(asked, "failed", this.clean(answer.reason));
      const { cfg } = asked.request;
      const popup = effectivePopup(cfg, this.ctx.registry.traits(cfg.source.type)) ?? {
        title: DEFAULT_TITLE,
      };
      const section = this.emptySection(asked, "ready");
      answer.items.forEach((f, i) => {
        const card = resolveCard(asked.popup?.(f) ?? popup, f, section.title, i);
        if (!card) return;
        section.cards.push(card);
        const k = pageKey(section.uid, card.key);
        if (!geoms.has(k)) geoms.set(k, f.olGeometry);
      });
      return section.cards.length ? section : this.emptySection(asked, "none");
    } catch (e) {
      return this.emptySection(asked, "failed", this.clean(whyNoAnswer(e)));
    }
  }

  /** What an answer puts in the row. One that makes no sense is a failure, never "no data". */
  private valueText(answer: Answer<PointValue>): Pick<Row, "state" | "text" | "interval"> {
    try {
      if (answer.kind === "failed") return { state: "failed", text: this.clean(answer.reason) };
      const found = answer.kind === "none" ? undefined : answer.items[0];
      if (!found) return { state: "nodata" };
      if (!found.interval) return { state: "value", text: formatValue(found.value) };
      // One more digit than a value, or a narrow class in kelvin would read as a point.
      const [lo, hi] = found.interval.map((n) => (n === null ? null : String(Number(n.toPrecision(5)))));
      const interval = lo === null ? `below ${hi}` : hi === null ? `${lo} or more` : `${lo} to ${hi}`;
      return { state: "value", text: `about ${formatValue(found.value)}`, interval };
    } catch (e) {
      return { state: "failed", text: this.clean(whyNoAnswer(e)) };
    }
  }

  /** A reason can quote an address: the user's key must not show. */
  private clean(reason: string): string {
    return this.ctx.keys.redact(reason, this.ctx.config.services);
  }

  private patchCard(uid: string, key: string, patch: Partial<Card>): void {
    this.sections = this.sections.map((s) =>
      s.uid === uid ? { ...s, cards: s.cards.map((c) => (c.key === key ? { ...c, ...patch } : c)) } : s,
    );
  }

  /** Starts what a card fills in later: the sanitised description and the live reading. */
  private enrich(uid: string, card: Card, signal: AbortSignal, limitMs: number): void {
    if (card.description) {
      const d = card.description;
      if (d.mode === "text") this.patchCard(uid, card.key, { descHtml: plainTextHtml(d.raw) });
      else
        void sanitizeHtml(d.raw).then(
          (descHtml) => {
            if (!signal.aborted) this.patchCard(uid, card.key, { descHtml });
          },
          () => undefined,
        );
    }
    if (card.live) {
      this.patchCard(uid, card.key, { liveState: "loading" });
      const reader = this.ctx.registry.liveReader(card.live.parser);
      void fetchLive(reader, card.live, signal, Date.now(), limitMs).then((liveState) => {
        if (!signal.aborted) this.patchCard(uid, card.key, { liveState });
      });
    }
  }

  /** Wide screens: beside the point, kept inside the window. Phones use the CSS bottom sheet. */
  private place(): void {
    const box = this.renderRoot.querySelector<HTMLElement>(".popup");
    if (!box || !this.point) return;
    const px = this.q?.screenPoint(this.point);
    if (!px) return;
    const w = box.offsetWidth;
    const h = box.offsetHeight;
    const f = this.ctx.scope.frame();
    const x = Math.max(8, Math.min(px[0] - f.left + 14, f.width - w - 8));
    const y = Math.max(8, Math.min(px[1] - f.top - h / 2, f.height - h - 8));
    this.style.setProperty("--x", `${x}px`);
    this.style.setProperty("--y", `${y}px`);
  }

  private rowView(r: Row) {
    const when = html`<span class="muted">${r.when}</span>`;
    let body;
    switch (r.state) {
      case "loading":
        body = html`<span class="muted">Loading…</span>`;
        break;
      case "value":
        body = html`<strong class="value">${r.text}</strong
          >${r.units ? html` ${renderUnits(this.ctx.config, r.units, { hiddenName: true })}` : nothing}${
            r.interval ? html` <span class="muted">(${r.interval})</span>` : nothing
          }`;
        break;
      case "nodata":
        body = html`<span class="muted">No data at this point</span>`;
        break;
      case "failed":
        body = html`<span class="err">Could not read the value: ${r.text}</span>`;
    }
    return html`<li data-uid=${r.uid}>
      <div class="name">${r.title} ${when}</div>
      <div class="val">${body}</div>
      ${r.from ? html`<div class="from muted">From ${r.from}</div>` : nothing}
    </li>`;
  }

  /** An image that failed (a missing thumbnail) is hidden rather than shown broken. */
  private imageError = {
    capture: true,
    handleEvent: (e: Event) => {
      if (e.target instanceof HTMLImageElement) e.target.hidden = true;
    },
  };

  private liveView(live: Card["liveState"]) {
    if (!live) return nothing;
    if (live === "loading") return html`<div class="live muted">Loading reading…</div>`;
    if (live.kind === "none") return html`<div class="live">No recent reading</div>`;
    if (live.kind === "failed")
      return html`<div class="live err">Latest reading: ${this.clean(live.reason)}</div>`;
    return live.items.map((line) => html`<div class="live">${line}</div>`);
  }

  private cardView(c: Card) {
    return html`<div class="card" data-key=${c.key}>
      <div class="ftitle">${c.title}</div>
      ${
        c.rows.length
          ? html`<dl class="fields">
              ${c.rows.map(
                (r) =>
                  html`<dt>${r.label}</dt>
                    <dd>${r.value}${r.units ? html` <span class="muted">${r.units}</span>` : nothing}</dd>`,
              )}
            </dl>`
          : nothing
      }
      ${this.liveView(c.liveState)}
      ${
        c.descHtml
          ? html`<div class="desc" @error=${this.imageError}>${unsafeHTML(c.descHtml)}</div>`
          : nothing
      }
      ${c.links.map(
        (l) =>
          html`<a
            class="link"
            href=${l.href}
            target="_blank"
            rel="noopener noreferrer"
            aria-label=${`${l.label}: ${c.title}`}
            >${l.label} ${icon("external")}</a
          >`,
      )}
    </div>`;
  }

  /** A feature page: the layer's name above the card. */
  private featureView(p: Extract<PopupPage, { kind: "feature" }>) {
    const section = this.sections.find((x) => x.uid === p.uid);
    const card = section?.cards.find((c) => c.key === p.cardKey);
    return html`<li class="feature" data-uid=${section?.layer ?? nothing} data-kind="feature">
      <section aria-labelledby="pp-layer">
        <div class="name" id="pp-layer">${p.layerTitle}</div>
        ${card ? this.cardView(card) : nothing}
      </section>
    </li>`;
  }

  private stepper() {
    const n = this.pages.length;
    const btn = (d: -1 | 1, label: string, ic: "chevronLeft" | "chevronRight") => {
      const off = this.pageIdx + d < 0 || this.pageIdx + d >= n;
      // aria-disabled, not disabled: a button that was just pressed keeps focus when it reaches the end.
      return html`<button
        class="icon-btn step"
        aria-label=${label}
        title=${label}
        aria-disabled=${off ? "true" : "false"}
        @click=${() => this.step(d)}
      >
        ${icon(ic)}
      </button>`;
    };
    return html`<div class="stepper">
      ${btn(-1, "Previous item", "chevronLeft")}
      <span class="count" aria-live="polite">${pageCount(this.pageIdx, n)}</span>
      ${btn(1, "Next item", "chevronRight")}
    </div>`;
  }

  override render() {
    if (!this.point) return nothing;
    const [lon, lat] = this.point;
    const label = coordLabel(lon, lat);
    const { config } = this.ctx;
    const width = this.sections.some((s) => s.state !== "none" && s.state !== "unknown")
      ? resolveFeaturePopup(config.app).width
      : 0;
    const cur = this.pages[this.pageIdx];
    const { checking, nothingHere, failed } = accountFor(this.sections, this.rows);
    const rows = [...this.rows].sort((a, b) => a.order - b.order);
    return html`<div
      class="popup glass"
      style=${width ? `--popup-w:${width}px` : nothing}
      role="dialog"
      aria-labelledby="pp-title"
      tabindex="-1"
      data-lat=${formatCoord(lat)}
      data-lon=${formatCoord(lon)}
    >
      <header>
        <h2 id="pp-title">Details at <span class="coords">${label}</span></h2>
        ${this.pages.length > 1 ? this.stepper() : nothing}
        <button
          class="icon-btn"
          aria-label="Close point values"
          title="Close (Esc)"
          @click=${() => this.close(true)}
        >
          ${icon("close")}
        </button>
      </header>
      <div class="scroll">
        <div role="status">
          ${checking.length ? html`<p class="account muted">Checking ${checking.join(", ")}…</p>` : nothing}
          ${
            nothingHere.length
              ? html`<p class="account muted">Nothing here: ${nothingHere.join(", ")}</p>`
              : nothing
          }
          ${failed.map((s) => html`<p class="failed err" data-uid=${s.layer}>${s.title}: ${s.reason}</p>`)}
        </div>
        <ul aria-live="polite">
          ${cur?.kind === "feature" ? this.featureView(cur) : rows.map((r) => this.rowView(r))}
        </ul>
      </div>
    </div>`;
  }

  static override styles = [
    ...MpElement.styles,
    unitStyles,
    css`
      :host {
        position: fixed;
        inset: 0;
        z-index: 30;
        pointer-events: none;
      }
      .popup {
        pointer-events: auto;
        position: fixed;
        inset-inline-start: var(--x, 8px);
        inset-block-start: var(--y, 8px);
        inline-size: min(var(--popup-w, 320px), calc(100cqw - 16px));
        max-block-size: calc(100cqh - 16px);
        display: flex;
        flex-direction: column;
        font-size: 13.5px;
      }
      .popup > header {
        flex: none;
        padding: 6px 9px 3px 17px;
      }
      .scroll {
        min-block-size: 0;
        overflow: auto;
        overscroll-behavior: contain;
        padding: 0 17px 14px;
        border-end-start-radius: var(--mp-r-card);
        border-end-end-radius: var(--mp-r-card);
      }
      header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
      }
      h2 {
        margin: 0;
        font-size: 14px;
        flex: 1 1 0;
        min-inline-size: 0;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .stepper {
        flex: none;
        display: inline-flex;
        align-items: center;
      }
      .stepper .count {
        font-size: 12px;
        color: var(--mp-fg-muted);
        white-space: nowrap;
        padding-inline: 2px;
      }
      .icon-btn.step {
        inline-size: 28px;
        block-size: 28px;
      }
      .icon-btn.step[aria-disabled="true"] {
        opacity: 0.4;
        cursor: default;
      }
      .icon-btn.step[aria-disabled="true"]:hover {
        background: none;
      }
      header .icon-btn {
        flex: none;
      }
      .account,
      .failed {
        margin: 0;
        overflow-wrap: anywhere;
      }
      .account {
        font-size: 12px;
        padding-block-end: 4px;
      }
      ul {
        list-style: none;
        margin: 0;
        padding: 0;
        display: grid;
        gap: 8px;
      }
      li {
        display: grid;
        gap: 2px;
        padding-block-start: 8px;
        border-block-start: 1px solid var(--mp-line);
      }
      .name {
        font-weight: 600;
      }
      .name .muted {
        font-weight: 400;
        font-size: 12px;
      }
      .value {
        font-size: 15px;
      }
      .err {
        color: var(--mp-error);
      }
      .failed {
        padding-block-end: 8px;
      }
      .link {
        color: var(--mp-accent-ink);
        display: inline-flex;
        align-items: center;
        gap: 4px;
        min-block-size: 24px;
      }
      .link svg.icon {
        inline-size: 14px;
        block-size: 14px;
      }
      .card {
        display: grid;
        gap: 4px;
        padding-block: 6px;
      }
      .card + .card {
        border-block-start: 1px solid var(--mp-line);
      }
      .ftitle {
        font-weight: 600;
        overflow-wrap: anywhere;
      }
      .fields {
        display: grid;
        grid-template-columns: max-content 1fr;
        gap: 2px 10px;
        margin: 0;
        font-size: 12px;
      }
      .fields dt {
        color: var(--mp-fg-muted);
      }
      .fields dd {
        margin: 0;
        overflow-wrap: anywhere;
      }
      .live {
        font-size: 13px;
      }
      .desc {
        max-block-size: 240px;
        overflow: auto;
        font-size: 12px;
        overflow-wrap: anywhere;
        border: 1px solid var(--mp-line);
        border-radius: 6px;
        padding: 4px 6px;
      }
      .desc table {
        inline-size: 100%;
        border-collapse: collapse;
        font-size: 12px;
      }
      .desc td,
      .desc th {
        padding: 2px 4px;
        text-align: start;
        vertical-align: top;
      }
      .desc tr:nth-child(even) {
        background: var(--mp-well);
      }
      .desc img {
        max-inline-size: 100%;
        block-size: auto;
      }
      .desc a {
        color: var(--mp-accent-ink);
      }
      /* A sheet at the bottom, clear of the credits. */
      @container (max-width: 720px) {
        .popup {
          inset-inline: var(--mp-inset);
          inset-block: auto calc(var(--mp-attr-h) + var(--mp-inset));
          inline-size: auto;
          max-block-size: 60cqh;
        }
      }
    `,
  ];
}

customElements.define("mp-point-popup", MpPointPopup);
