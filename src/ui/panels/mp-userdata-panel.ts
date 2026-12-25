// "My data": bring your own data onto the map (CSV, KML/KMZ, GeoJSON files, a link, an ArcGIS service),
// draw points with an icon and track lines, and export it all. Everything stays in this browser; nothing is
// uploaded. The drop target is the map itself (see map/userData.ts) and this panel; the file picker is the
// keyboard path for both. The panel holds only UI state; the layers live in services/userDataStore.ts.
import { css, html, nothing, svg } from "lit";
import { MpElement } from "../base";
import type { MarkerChoice } from "../../map/userData";
import { icon } from "../icons";
import { hideDrawerForDrawing } from "../tools/dataAccessState";
import { UserDataElement } from "../tools/userDataBase";

const ACCEPT =
  ".csv,.tsv,.txt,.kml,.kmz,.geojson,.json,text/csv,application/json,application/geo+json,application/vnd.google-earth.kml+xml,application/vnd.google-earth.kmz";

interface Msg {
  kind: "ok" | "error";
  text: string;
}

export class MpUserDataPanel extends UserDataElement {
  static override properties = {
    ...MpElement.properties,
    msg: { state: true },
    busy: { state: true },
    over: { state: true },
    marker: { state: true },
    drawing: { state: true },
    url: { state: true },
  };
  declare msg: Msg | null;
  declare busy: boolean;
  declare over: boolean;
  declare marker: MarkerChoice | null;
  declare drawing: "point" | "line" | null;
  declare url: string;
  private offDraw: (() => void) | null = null;

  constructor() {
    super();
    this.msg = null;
    this.busy = false;
    this.over = false;
    this.marker = null;
    this.drawing = null;
    this.url = "";
  }

  // The drawing tool outlives the drawer (phones close it while drawing), so nothing is cancelled here.
  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.offDraw?.();
    this.offDraw = null;
  }

  protected override willUpdate(changed: Map<PropertyKey, unknown>): void {
    super.willUpdate(changed);
    const t = this.tools;
    if (t && !this.marker) {
      const m = t.cfg.marker;
      this.marker = { icon: m.defaultIcon, size: m.defaultSize, color: m.defaultColor };
    }
    if (t && !this.offDraw) {
      this.drawing = t.isDrawing();
      this.offDraw = t.onDrawChange(() => (this.drawing = t.isDrawing()));
    }
  }

  focusFirst(): void {
    this.renderRoot.querySelector<HTMLElement>("button:not([disabled]), input")?.focus();
  }

  // ---------- adding ----------

  private async finish(
    results: Promise<{ ok: boolean; title?: string; message?: string; error?: string }[]>,
  ) {
    this.busy = true;
    this.msg = null;
    const rs = await results;
    this.busy = false;
    const bad = rs.filter((r) => !r.ok);
    const good = rs.filter((r) => r.ok);
    const lines = [
      ...good.map((r) => `Added ${r.title} (${r.message}).`),
      ...bad.map((r) => r.error ?? "That could not be read."),
    ];
    this.msg = { kind: bad.length && !good.length ? "error" : "ok", text: lines.join(" ") };
  }

  private onFiles(files: FileList | File[] | null) {
    const t = this.tools;
    if (!t || !files || !files.length) return;
    void this.finish(Promise.all([...files].map((f) => t.addFile(f))));
  }

  private onPick(e: Event) {
    const input = e.target as HTMLInputElement;
    this.onFiles(input.files);
    input.value = ""; // the same file can be chosen again
  }

  private onDrop(e: DragEvent) {
    e.preventDefault();
    this.over = false;
    const t = this.tools;
    if (t && e.dataTransfer) void this.finish(t.addDropped(e.dataTransfer));
  }

  private onSubmitUrl(e: Event) {
    e.preventDefault();
    const t = this.tools;
    if (!t || !this.url.trim()) return;
    const u = this.url;
    void this.finish(
      t.addUrl(u).then((r) => {
        if (r.ok) this.url = "";
        return [r];
      }),
    );
  }

  // ---------- drawing ----------

  private startDraw(kind: "point" | "line") {
    const t = this.tools;
    const marker = this.resolved();
    if (!t || !marker) return;
    if (t.isDrawing() === kind) return t.cancelDraw();
    // Phones: the drawer covers the map, so close it and draw one item, then bring it back.
    const phone = window.matchMedia?.("(max-width: 640px)").matches ?? false;
    const restore = phone ? hideDrawerForDrawing(this.ctx) : () => {};
    t.draw(kind, marker, { once: phone });
    if (phone) {
      const off = t.onDrawChange(() => {
        if (t.isDrawing()) return;
        off();
        restore();
      });
    }
  }

  private exportAs(format: "geojson" | "kml") {
    const out = this.tools?.exportText(format);
    if (!out) return;
    const url = URL.createObjectURL(new Blob([out.text], { type: `${out.mime};charset=utf-8` }));
    const a = document.createElement("a");
    a.href = url;
    a.download = out.name;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  // ---------- render ----------

  private iconGrid() {
    const t = this.tools;
    const m = this.marker;
    if (!t || !m) return nothing;
    const colour = t.cfg.colors.find((c) => c.id === m.color)?.value ?? "#1a73e8";
    return html`<fieldset>
      <legend>Point icon</legend>
      <div class="icons">
        ${t.cfg.icons.map(
          (i) =>
            html`<label class="ico">
              <input
                type="radio"
                name="ud-icon"
                .value=${i.id}
                .checked=${m.icon === i.id}
                @change=${() => (this.marker = { ...m, icon: i.id })}
              />
              <span class="face"
                ><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                  ${svg`<path d=${i.path} fill=${m.icon === i.id ? colour : "currentColor"} fill-rule="evenodd"></path>`}
                </svg></span
              >
              <span class="visually-hidden">${i.label}</span>
            </label>`,
        )}
      </div>
    </fieldset>`;
  }

  private colourPicker() {
    const t = this.tools;
    const m = this.marker;
    if (!t || !m) return nothing;
    return html`<fieldset>
      <legend>Colour</legend>
      <div class="swatches">
        ${t.cfg.colors.map(
          (c) =>
            html`<label class="swatch">
              <input
                type="radio"
                name="ud-colour"
                .value=${c.id}
                .checked=${m.color === c.id}
                @change=${() => (this.marker = { ...m, color: c.id })}
              />
              <span class="chip" style=${`background:${c.value}`}></span>
              <span class="visually-hidden">${c.label}</span>
            </label>`,
        )}
      </div>
    </fieldset>`;
  }

  /** The marker with the colour id resolved to its value (what the map wants). */
  private resolved(): MarkerChoice | null {
    const t = this.tools;
    const m = this.marker;
    if (!t || !m) return null;
    return { ...m, color: t.cfg.colors.find((c) => c.id === m.color)?.value ?? m.color };
  }

  override render() {
    const t = this.tools;
    if (!t) return html`<p class="muted pad">My data is turned off in this build.</p>`;
    const m = this.marker;
    const layers = this.userLayers;
    const exportable = t.exportable().length > 0;
    const { marker: lim } = t.cfg;
    return html`<div
      class=${this.over ? "wrap over" : "wrap"}
      @dragover=${(e: DragEvent) => {
        e.preventDefault();
        this.over = true;
      }}
      @dragleave=${() => (this.over = false)}
      @drop=${this.onDrop}
    >
      <p class="privacy" id="ud-privacy">
        <strong>Your data stays in this browser.</strong> Files are read on your device and are never
        uploaded. Layers are kept in this browser's storage so they are still here after a reload; you can
        remove them at any time.
      </p>

      <section aria-labelledby="ud-add">
        <h3 id="ud-add">Add data</h3>
        <div class="drop">
          <p>Drop a CSV, KML, KMZ or GeoJSON file here, or anywhere on the map.</p>
          <button
            class="btn"
            aria-describedby="ud-privacy"
            @click=${() => this.renderRoot.querySelector<HTMLInputElement>("#ud-file")?.click()}
          >
            ${icon("upload")} Choose files
          </button>
          <input
            id="ud-file"
            type="file"
            multiple
            accept=${ACCEPT}
            hidden
            tabindex="-1"
            aria-label="Choose data files"
            @change=${this.onPick}
          />
          <p class="muted small">
            CSV needs latitude and longitude columns (lat, latitude or y; lon, long, longitude or x).
          </p>
        </div>
        <form @submit=${this.onSubmitUrl}>
          <label for="ud-url">Web address of a file or ArcGIS service</label>
          <div class="row">
            <input
              id="ud-url"
              type="text"
              inputmode="url"
              autocomplete="off"
              spellcheck="false"
              placeholder="https://…/FeatureServer/0"
              .value=${this.url}
              @input=${(e: Event) => (this.url = (e.target as HTMLInputElement).value)}
            />
            <button class="btn" type="submit" ?disabled=${this.busy}>Add</button>
          </div>
          <p class="muted small">
            A CSV, KML, KMZ or GeoJSON link, or an ArcGIS MapServer, FeatureServer or ImageServer URL. The
            server must allow other sites to read it; if it does not, download the file and add it here.
          </p>
        </form>
        <div class="msg-box" data-role="result" role="status" aria-live="polite">
          ${this.busy ? html`<p class="muted">Reading…</p>` : nothing}
          ${this.msg && this.msg.kind === "ok" ? html`<p class="ok">${this.msg.text}</p>` : nothing}
        </div>
        ${this.msg && this.msg.kind === "error" ? html`<p class="err" role="alert">${this.msg.text}</p>` : nothing}
      </section>

      <section aria-labelledby="ud-draw">
        <h3 id="ud-draw">Draw</h3>
        ${this.iconGrid()} ${this.colourPicker()}
        <div class="size">
          <label for="ud-size">Icon size</label>
          <input
            id="ud-size"
            type="range"
            min=${lim.minSize}
            max=${lim.maxSize}
            .value=${String(m?.size ?? lim.defaultSize)}
            @input=${(e: Event) => m && (this.marker = { ...m, size: Number((e.target as HTMLInputElement).value) })}
          />
          <output for="ud-size">${m?.size ?? lim.defaultSize} px</output>
        </div>
        <div class="row wrapbtn">
          <button
            class="btn"
            aria-pressed=${this.drawing === "point"}
            @click=${() => this.startDraw("point")}
          >
            ${this.drawing === "point" ? "Stop placing points" : "Place points"}
          </button>
          <button class="btn" aria-pressed=${this.drawing === "line"} @click=${() => this.startDraw("line")}>
            ${this.drawing === "line" ? "Cancel line" : "Draw a line"}
          </button>
          <button
            class="btn"
            @click=${() => {
              const r = this.resolved();
              if (r) t.addPointAtCentre(r);
            }}
          >
            Add point at map centre
          </button>
        </div>
        <p class="muted small" aria-live="polite">
          ${
            this.drawing === "point"
              ? "Click the map to place a point. Press Esc or Stop to finish."
              : this.drawing === "line"
                ? "Click each vertex, double-click to finish the line. Press Esc to cancel."
                : "Pick an icon, colour and size, then place points on the map or draw a track line."
          }
        </p>
      </section>

      <section aria-labelledby="ud-layers">
        <h3 id="ud-layers">Your layers</h3>
        ${
          layers.length
            ? html`<ul class="layers">
                ${layers.map(
                  (l) =>
                    html`<li data-user-layer=${l.id}>
                      <div class="lrow">
                        <button
                          class="icon-btn"
                          aria-label=${l.visible ? `Hide ${l.title}` : `Show ${l.title}`}
                          aria-pressed=${!l.visible}
                          @click=${() => t.data.setVisible(l.id, !l.visible)}
                        >
                          ${icon(l.visible ? "visible" : "hidden")}
                        </button>
                        <span class="ltitle"
                          >${l.title} ${l.note ? html`<span class="muted small">${l.note}</span>` : nothing}
                          ${
                            l.notSaved
                              ? html`<span class="warn small"
                                  >Too big to save here; it will be gone after a reload.</span
                                >`
                              : nothing
                          }</span
                        >
                        ${
                          l.kind === "geojson"
                            ? html`<button
                                class="icon-btn"
                                aria-label=${`Zoom to ${l.title}`}
                                title="Zoom to this layer"
                                @click=${() => t.zoomTo(l.id)}
                              >
                                ${icon("crosshair")}
                              </button>`
                            : nothing
                        }
                        <button
                          class="icon-btn"
                          aria-label=${`Remove ${l.title}`}
                          @click=${() => t.data.remove(l.id)}
                        >
                          ${icon("delete")}
                        </button>
                      </div>
                      ${
                        l.drawn && l.data
                          ? html`<ul class="items">
                              ${l.data.features.map((f) => {
                                const name = String(f.properties?.["name"] ?? "Item");
                                return html`<li>
                                  <span>${name}</span>
                                  <button
                                    class="icon-btn"
                                    aria-label=${`Remove ${name}`}
                                    @click=${() => t.data.removeFeature(String(f.id))}
                                  >
                                    ${icon("delete")}
                                  </button>
                                </li>`;
                              })}
                            </ul>`
                          : nothing
                      }
                    </li>`,
                )}
              </ul>`
            : html`<p class="muted">Nothing added yet.</p>`
        }
      </section>

      <section aria-labelledby="ud-export">
        <h3 id="ud-export">Export and clear</h3>
        <div class="row wrapbtn">
          <button class="btn" ?disabled=${!exportable} @click=${() => this.exportAs("geojson")}>
            ${icon("download")} Export GeoJSON
          </button>
          <button class="btn" ?disabled=${!exportable} @click=${() => this.exportAs("kml")}>
            ${icon("download")} Export KML
          </button>
          <button class="btn" ?disabled=${!layers.length} @click=${() => t.data.clear()}>
            ${icon("delete")} Remove all my data
          </button>
        </div>
        <p class="muted small">
          Exports include files and drawings. ArcGIS services are not included; they are read live from their
          server.
        </p>
      </section>
    </div>`;
  }

  static override styles = [
    ...MpElement.styles,
    css`
      :host {
        display: block;
      }
      .wrap {
        padding: 8px 12px 20px;
        display: grid;
        gap: 14px;
        font-size: 13px;
      }
      .wrap.over {
        outline: 3px dashed var(--mp-accent);
        outline-offset: -3px;
      }
      .pad {
        padding: 16px;
      }
      h3 {
        margin: 0 0 6px;
        font-size: 13px;
      }
      p {
        margin: 0 0 6px;
      }
      .privacy {
        padding: 8px 10px;
        border-radius: 8px;
        background: var(--mp-accent-bg);
      }
      .small {
        font-size: 12px;
      }
      .drop {
        border: 2px dashed var(--mp-border);
        border-radius: 10px;
        padding: 10px;
        margin-block-end: 10px;
        display: grid;
        gap: 6px;
        justify-items: start;
      }
      label {
        display: block;
        font-size: 12px;
        margin-block-end: 2px;
      }
      input[type="text"] {
        flex: 1;
        min-inline-size: 0;
        padding: 6px 8px;
        border-radius: 8px;
        border: 1px solid var(--mp-border);
        background: var(--mp-surface);
      }
      .row {
        display: flex;
        gap: 6px;
        align-items: center;
      }
      .wrapbtn {
        flex-wrap: wrap;
      }
      .ok {
        color: var(--mp-fg);
      }
      .err {
        color: var(--mp-error);
      }
      .warn {
        color: var(--mp-warn);
        display: block;
      }
      fieldset {
        border: 0;
        margin: 0 0 8px;
        padding: 0;
        min-inline-size: 0;
      }
      legend {
        font-size: 12px;
        padding: 0;
        margin-block-end: 4px;
      }
      .icons {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(40px, 1fr));
        gap: 4px;
      }
      .ico,
      .swatch {
        position: relative;
        margin: 0;
      }
      .ico input,
      .swatch input {
        position: absolute;
        opacity: 0;
        inset: 0;
        inline-size: 100%;
        block-size: 100%;
        margin: 0;
        cursor: pointer;
      }
      .face {
        display: grid;
        place-items: center;
        block-size: 40px;
        border: 1px solid var(--mp-border);
        border-radius: 8px;
        background: var(--mp-surface-2);
        color: var(--mp-fg);
      }
      .face svg {
        inline-size: 24px;
        block-size: 24px;
      }
      input:checked + .face {
        border-color: var(--mp-accent);
        box-shadow: 0 0 0 2px var(--mp-accent);
        background: var(--mp-accent-bg);
      }
      input:focus-visible + .face,
      input:focus-visible + .chip {
        outline: 2px solid var(--mp-focus);
        outline-offset: 2px;
      }
      .swatches {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
      }
      .swatch {
        inline-size: 32px;
        block-size: 32px;
      }
      .chip {
        display: block;
        inline-size: 32px;
        block-size: 32px;
        border-radius: 50%;
        border: 2px solid var(--mp-border);
      }
      input:checked + .chip {
        border-color: var(--mp-fg);
        box-shadow:
          0 0 0 2px var(--mp-bg),
          0 0 0 4px var(--mp-fg);
      }
      .size {
        display: flex;
        align-items: center;
        gap: 8px;
        margin-block-end: 8px;
      }
      .size label {
        margin: 0;
      }
      .size input {
        flex: 1;
      }
      output {
        inline-size: 5ch;
        text-align: end;
        font-variant-numeric: tabular-nums;
      }
      .btn[aria-pressed="true"] {
        background: var(--mp-accent-bg);
        border-color: var(--mp-accent);
        color: var(--mp-accent);
      }
      .btn:disabled {
        opacity: 0.5;
        cursor: default;
      }
      ul {
        list-style: none;
        margin: 0;
        padding: 0;
      }
      .layers {
        display: grid;
        gap: 6px;
      }
      .layers > li {
        border: 1px solid var(--mp-border);
        border-radius: 10px;
        padding: 4px;
        background: var(--mp-surface-2);
      }
      .lrow {
        display: flex;
        align-items: center;
        gap: 4px;
      }
      .ltitle {
        flex: 1;
        overflow-wrap: anywhere;
        display: grid;
      }
      .items {
        padding: 2px 8px 4px 40px;
      }
      .items li {
        display: flex;
        align-items: center;
        justify-content: space-between;
      }
      @media (max-width: 640px) {
        .btn,
        .icon-btn {
          min-block-size: 44px;
        }
        .icon-btn {
          min-inline-size: 44px;
        }
        input[type="text"] {
          min-block-size: 44px;
        }
      }
    `,
  ];
}

customElements.define("mp-userdata-panel", MpUserDataPanel);
