// Layer description (ⓘ): a modal <dialog> with, when no service has the layer, why; the service that draws the
// layer now, every service with its dates, a replacement's own words, coverage, facts and links. Rows come from infoFields.ts; everything is
// from config, except the description.
// The native dialog gives the focus trap (everything else is inert), Esc to close and focus return.
// The sample image is shown without `crossOrigin`: it is only displayed, never read back.
import { LitElement, css, html, nothing } from "lit";
import { unsafeHTML } from "lit/directives/unsafe-html.js";
import { fallbackAt } from "../../core/sourceChain";
import type { LayerConfig, LayerFallback, LayerInstance } from "../../core/types";
import type { LayerCoverage } from "../../core/coverage";
import { serviceLines, whyNoData } from "../../services/coverageText";
import { formatDay, formatLatest } from "../../services/latestDates";
import { whenText } from "../../time/window";
import { loadDescription, type ParsedDescription } from "../../services/serviceDescription";
import { contactLink } from "../contactLink";
import type { AppContext } from "../context";
import { icon } from "../icons";
import type { LayerTool } from "../registry";
import { sharedStyles } from "../styles";
import { renderUnits, unitStyles } from "../tooltip";
import {
  coverageFacts,
  doiPieces,
  infoContent,
  serviceRows,
  type InfoContent,
  type ServiceRef,
  withoutOwn,
} from "./infoFields";

const external = (url: string, text: unknown) =>
  html`<a href=${url} target="_blank" rel="noopener noreferrer"
    >${text}<span class="visually-hidden"> (opens in a new tab)</span></a
  >`;
const serviceLink = (s: ServiceRef) => (s.url ? external(s.url, s.name) : s.name);

export class MpInfoDialog extends LitElement {
  static override properties = {
    cfg: { attribute: false },
    ctx: { attribute: false },
    uid: { attribute: false },
    about: { state: true },
    extent: { state: true },
    noImage: { state: true },
    explain: { attribute: false },
  };
  declare cfg: LayerConfig;
  declare ctx: AppContext;
  /** The layer's instance on the map; absent = the first one with this layer's id, if any. */
  declare uid: string | undefined;
  declare noImage: boolean;
  /** Opened to answer "why is there no data": start at that part and mark it. */
  declare explain: boolean;
  /** The service's description of the product in use: absent when it has none. */
  declare about:
    { url: string; state: "loading" | "error" } | { url: string; data: ParsedDescription } | null;
  declare extent: [number, number, number, number] | undefined;

  private unsubscribe: (() => void)[] = [];
  private abort: AbortController | null = null;

  constructor() {
    super();
    this.noImage = false;
    this.about = null;
    this.extent = undefined;
    this.uid = undefined;
    this.explain = false;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    const refresh = () => {
      this.loadAbout();
      this.requestUpdate();
    };
    this.unsubscribe = [
      this.ctx.active.subscribe(refresh),
      this.ctx.store.subscribe((next, prev) => {
        if (next.layers !== prev.layers) refresh();
      }),
    ];
    void this.ctx.snapshots.latest().then((s) => (this.extent = s?.layers[this.cfg.id]?.extent));
    this.loadAbout();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.unsubscribe.forEach((off) => off());
    this.abort?.abort();
    this.abort = null;
    this.about = null;
  }

  /** Chain position of the service in use; a layer that is not on the map starts with its own. */
  private index(): number {
    const inst = this.instance();
    return inst ? this.ctx.active.get(inst.uid).index : 0;
  }

  private instance(): LayerInstance | undefined {
    const layers = this.ctx.store.get().layers;
    return layers.find((l) => l.uid === this.uid) ?? layers.find((l) => l.id === this.cfg.id);
  }

  private fallback(): LayerFallback | null {
    return fallbackAt(this.cfg, this.index());
  }

  private loadAbout(): void {
    const desc = this.fallback()?.description;
    if (desc?.url === this.about?.url) return;
    this.abort?.abort();
    if (!desc) {
      this.about = null;
      return;
    }
    const abort = (this.abort = new AbortController());
    this.about = { url: desc.url, state: "loading" };
    loadDescription(desc, abort.signal).then(
      (data) => {
        if (!abort.signal.aborted) this.about = { url: desc.url, data };
      },
      () => {
        if (!abort.signal.aborted) this.about = { url: desc.url, state: "error" };
      },
    );
  }

  /** Open the modal after the first render. */
  async show(): Promise<void> {
    await this.updateComplete;
    const d = this.renderRoot.querySelector("dialog");
    if (d && !d.open) d.showModal();
    const part = this.explain ? this.renderRoot.querySelector<HTMLElement>("[data-explain]") : null;
    (part ?? this.renderRoot.querySelector<HTMLElement>("[data-close]"))?.focus();
  }

  private close = () => {
    this.renderRoot.querySelector("dialog")?.close();
  };

  override render() {
    const lt = this.ctx.latest.latestFor(this.cfg.id);
    const index = this.index();
    const fallback = fallbackAt(this.cfg, index);
    const inst = this.instance();
    const { active, store } = this.ctx;
    const asked = inst?.when ?? store.get().when;
    const dates = this.ctx.coverage.of(this.cfg, asked, active.clock(inst?.uid));
    const none = dates.none && !(inst && active.get(inst.uid).status === "ok");
    const c = infoContent(this.cfg, lt ? formatLatest(lt) : undefined, fallback, (source) =>
      Boolean(this.ctx.registry.traits(source.type).repainted),
    );
    const described = this.about && "data" in this.about ? this.about.data : undefined;
    const coverage = fallback
      ? coverageFacts(fallback, described?.coverage)
      : coverageFacts({
          ...(lt?.start ? { start: lt.start } : {}),
          ...(lt?.start ? { end: lt.latest } : {}),
          ...(this.extent ? { extent: this.extent } : {}),
        });
    const facts = [...c.facts.filter((f) => !none || f.label !== "Status"), ...coverage];
    return html`<dialog
      class="glass"
      aria-labelledby="info-title"
      aria-describedby="info-body"
      @close=${() => this.remove()}
      @keydown=${(e: KeyboardEvent) => {
        // Esc closes the dialog only, not the drawer behind it (the app listens for Esc globally).
        if (e.key === "Escape") {
          e.stopPropagation();
          e.preventDefault();
          this.close();
        }
      }}
      @click=${(e: MouseEvent) => {
        if (e.target === e.currentTarget) this.close(); // backdrop click
      }}
    >
      <header>
        <h2 id="info-title">${c.title}</h2>
        <button
          class="icon-btn"
          data-close
          aria-label="Close layer description"
          title="Close"
          @click=${this.close}
        >
          ${icon("close")}
        </button>
      </header>
      <div id="info-body" class="body">
        ${none ? this.renderWhy(dates) : nothing}
        ${
          c.sampleImage && !this.noImage
            ? html`<img
                src=${c.sampleImage}
                alt=${`Sample image of ${c.title}`}
                loading="lazy"
                referrerpolicy="no-referrer"
                @error=${() => (this.noImage = true)}
              />`
            : nothing
        }
        ${c.description ? html`<p class="desc">${c.description}</p>` : nothing}
        ${none ? nothing : this.renderService(index)} ${this.renderDates(dates, none)}
        ${this.renderFacts(!fallback && dates.spans[0]?.down ? withoutOwn(facts) : facts)}
        ${this.renderCoverage(c, coverage, Boolean(fallback))} ${this.renderAbout()}
        ${
          c.links.length
            ? html`<h3>Links</h3>
                <ul class="links">
                  ${c.links.map(
                    (l) =>
                      html`<li>
                        <a href=${l.url} target="_blank" rel="noopener noreferrer"
                          >${l.label}<span class="visually-hidden"> (opens in a new tab)</span></a
                        >
                      </li>`,
                  )}
                </ul>`
            : html`<p class="muted">No further information is available for this layer.</p>`
        }
      </div>
    </dialog>`;
  }

  /** Why the icon is red: no service has any data for this layer. */
  private renderWhy(c: LayerCoverage) {
    return html`<section
      class=${this.explain ? "why marked" : "why"}
      data-role="no-data"
      data-explain
      tabindex="-1"
      aria-labelledby="why-title"
    >
      <h3 id="why-title">${icon("info")} No data available</h3>
      ${whyNoData(this.ctx.config, this.cfg, c).map((p) => html`<p>${p}</p>`)}
      ${this.cfg.statusNote ? html`<p>Notes: ${this.cfg.statusNote}</p>` : nothing}
      ${contactLink(this.ctx, this.cfg, c)}
    </section>`;
  }

  /** Every service that can draw the layer, in the order they are tried, with the dates each one has. */
  private renderDates(c: LayerCoverage, none: boolean) {
    const lines = serviceLines(this.ctx.config, this.cfg, c);
    if (none || (lines.length < 2 && !c.range.start && !c.range.end)) return nothing;
    const inUse = this.instance() ? this.index() : -1;
    return html`<section
      class=${this.explain ? "marked" : ""}
      data-role="dates"
      data-explain
      tabindex="-1"
      aria-labelledby="dates-title"
    >
      <h3 id="dates-title">Services and dates</h3>
      <ol class="services">
        ${lines.map(
          (l) =>
            html`<li class=${l.down ? "down" : ""}>
              <b>${l.name}</b
              >${l.index === inUse && !l.down ? " (in use)" : ""}${l.product ? `: ${l.product}` : ""}
              <span class="dates"
                >${l.dates}${l.down || l.covers ? "" : `. No data for ${whenText(c.when, formatDay)}`}</span
              >
            </li>`,
        )}
      </ol>
      ${lines.length > 1 ? html`<p class="note">Tried in this order until one can draw the selected day.</p>` : nothing}
      ${c.covered && !c.spans[0]?.down ? nothing : contactLink(this.ctx, this.cfg, c)}
    </section>`;
  }

  private renderService(index: number) {
    const s = serviceRows(this.ctx.config, this.cfg, index);
    const f = s.fallback;
    return html`<dl data-role="service">
        <dt>Displayed via</dt>
        <dd data-role="via">${serviceLink(s.via)}</dd>
        ${
          f
            ? html`<dt>Product used</dt>
                <dd>${f.url ? external(f.url, f.product) : f.product}</dd>
                ${
                  f.differs
                    ? html`<dt>How it differs</dt>
                        <dd>${f.differs}</dd>`
                    : nothing
                }`
            : nothing
        }
        ${
          s.credit
            ? html`<dt>Credit</dt>
                <dd data-role="credit">
                  ${doiPieces(s.credit).map((p) => (p.url ? external(p.url, p.text) : p.text))}
                </dd>`
            : nothing
        }
        ${
          s.licenceUrl
            ? html`<dt>Licence</dt>
                <dd>${external(s.licenceUrl, `Licence of ${s.via.name}`)}</dd>`
            : nothing
        }
      </dl>
      <p class="note" role="status">
        ${f ? `The layer's usual service (${f.usual}) could not draw this date.` : nothing}
      </p> `;
  }

  private renderFacts(facts: InfoContent["facts"]) {
    if (!facts.length) return nothing;
    return html`<dl>
      ${facts.map(
        (f) =>
          html`<dt>${f.label}</dt>
            <dd>
              ${f.kind === "units" ? renderUnits(this.ctx.config, f.value, { hiddenName: true }) : f.value}
            </dd>`,
      )}
    </dl>`;
  }

  /** What the rows above don't say about coverage: a pointer to the document. */
  private renderCoverage(c: InfoContent, rows: InfoContent["facts"], onFallback: boolean) {
    const hasArea = rows.some((r) => r.label === "Area covered");
    // The layer's own dataset says nothing about a replacement's coverage.
    if (onFallback || hasArea) return nothing;
    if (!c.coverageDoc) return nothing;
    const what = rows.length ? "The area covered is" : "Temporal and geographic coverage are";
    return html`<p class="muted note">${what} listed in the coverage document linked below.</p>`;
  }

  private renderAbout() {
    const about = this.about;
    const fallback = this.fallback();
    if (!about || !fallback) return nothing;
    const service = this.ctx.config.services?.get(fallback.service);
    const name = service?.shortName ?? service?.name ?? new URL(about.url).host;
    const data = "data" in about ? about.data : undefined;
    return html`<section
      data-role="about"
      aria-busy=${!data && "state" in about && about.state === "loading"}
    >
      <h3>Description from ${name}</h3>
      ${
        data
          ? html`${data.title ? html`<p class="about-title">${data.title}</p>` : nothing}
              <div class="about">${unsafeHTML(data.html)}</div>
              ${this.renderFacts(data.facts)}
              ${
                data.links.length
                  ? html`<ul class="links">
                      ${data.links.map((l) => html`<li>${external(l.url, l.label)}</li>`)}
                    </ul>`
                  : nothing
              }`
          : html`<p class="muted" role="status">
              ${"state" in about && about.state === "loading" ? "Loading the description…" : "The description could not be loaded."}
            </p>`
      }
      <p class="note">${external(about.url, `Source of this description (${new URL(about.url).host})`)}</p>
    </section>`;
  }

  static override styles = [
    ...sharedStyles,
    unitStyles,
    css`
      /* Modal, so in the top layer: this belongs to the window and not to the portal. What is in it scrolls. */
      dialog {
        position: fixed;
        inline-size: min(560px, calc(100vw - 24px));
        max-block-size: calc(100dvh - 24px);
        padding: 0;
        border: 0;
        background: none;
        overflow: visible;
      }
      dialog[open] {
        display: flex;
        flex-direction: column;
      }
      dialog::backdrop {
        background: var(--mp-dim);
      }
      header {
        flex: none;
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 10px 11px 6px 20px;
      }
      h2 {
        flex: 1;
        margin: 0;
        font-size: 18px;
        font-weight: 700;
      }
      h3 {
        margin: 12px 0 4px;
        font-size: 13px;
      }
      .body {
        min-block-size: 0;
        overflow: auto;
        overscroll-behavior: contain;
        padding: 6px 20px 20px;
        border-end-start-radius: var(--mp-r-card);
        border-end-end-radius: var(--mp-r-card);
      }
      img {
        display: block;
        max-inline-size: 100%;
        block-size: auto;
        border-radius: 8px;
        margin-block-end: 12px;
      }
      .desc {
        white-space: pre-line;
        margin: 0 0 12px;
      }
      dl {
        display: grid;
        grid-template-columns: minmax(7em, max-content) 1fr; /* the lists below each other line up */
        gap: 4px 12px;
        margin: 0 0 8px;
      }
      dt {
        color: var(--mp-fg-muted);
      }
      dd {
        margin: 0;
        overflow-wrap: anywhere;
      }
      .note {
        font-size: 12px;
      }
      section {
        margin-block-end: 12px;
      }
      section p {
        margin: 0 0 6px;
      }
      section:focus {
        outline: none;
      }
      section:focus-visible {
        outline: 2px solid var(--mp-focus);
        outline-offset: 2px;
      }
      .why,
      .marked {
        padding: 8px 12px;
        border-inline-start: 4px solid var(--mp-line);
        border-radius: 4px;
      }
      .why {
        border-color: var(--mp-error);
      }
      .marked {
        --mp-fg-muted: var(--mp-fg);
        --mp-accent-ink: var(--mp-fg);
        background: var(--mp-accent-bg);
      }
      .why.marked {
        background: var(--mp-error-bg);
      }
      section h3 {
        display: flex;
        align-items: center;
        gap: 6px;
        margin-block-start: 0;
      }
      .why h3 svg.icon {
        inline-size: 18px;
        block-size: 18px;
        color: var(--mp-error);
      }
      .services {
        margin: 0 0 6px;
        padding-inline-start: 20px;
        display: grid;
        gap: 6px;
      }
      .services .dates {
        display: block;
        color: var(--mp-fg-muted);
        font-variant-numeric: tabular-nums;
      }
      [role="status"]:empty {
        margin: 0;
      }
      .about {
        overflow-wrap: anywhere;
      }
      .about img {
        max-inline-size: 100%;
      }
      .links {
        margin: 0;
        padding-inline-start: 18px;
        display: grid;
        gap: 6px;
      }
      a {
        color: var(--mp-accent-ink);
        overflow-wrap: anywhere;
      }
    `,
  ];
}

customElements.define("mp-info-dialog", MpInfoDialog);

/** Open the layer description for a layer. Exposed for tests and other tools. */
export function openInfo(
  ctx: AppContext,
  cfg: LayerConfig,
  uid?: string,
  { explain = false }: { explain?: boolean } = {},
): void {
  const { root } = ctx.scope;
  root.querySelector("mp-info-dialog")?.remove();
  const el = document.createElement("mp-info-dialog") as MpInfoDialog;
  el.ctx = ctx;
  el.cfg = cfg;
  el.uid = uid;
  el.explain = explain;
  root.append(el);
  void el.show();
}

/** Whether a layer has a description worth showing (shared by the Active Layers tool and the layer list). */
export function hasInfo(cfg: LayerConfig): boolean {
  return cfg.kind === "data" || cfg.kind === "imagery" || Boolean(cfg.info || cfg.description);
}

export const infoTool: Readonly<LayerTool> = {
  id: "info",
  scope: "layer",
  label: "Layer description",
  icon: "info",
  order: 20,
  applies: hasInfo,
  run: (ctx, inst, cfg) => openInfo(ctx, cfg, inst.uid),
};
