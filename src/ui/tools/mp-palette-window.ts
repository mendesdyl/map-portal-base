// The palette editor: a movable, non-modal <mp-float-window> (id "palette"; size from app.json
// `ui.windows.palette`), one reused for every layer instance. It holds the palette picker, a large
// palette bar with two draggable range handles (pointer, or keyboard as role="slider"), manual
// min / max, linear / log scale, the Kelvin readout and Reset. The window's own bar follows a drag
// at once; the store (URL and tiles) is updated about 300 ms after the last change.
// Opened through paletteEditor.ts, which imports this module on demand.
import { html, css, nothing } from "lit";
import { live } from "lit/directives/live.js";
import { MpElement } from "../base";
import { updateLayer } from "../../core/actions";
import { resolveWindow } from "../../core/ui";
import type {
  AppState,
  LayerConfig,
  LayerInstance,
  OutsideMode,
  PaletteConfig,
  ScaleType,
} from "../../core/types";
import { paletteFor } from "../../core/palettes";
import { serviceOf } from "../../core/sourceChain";
import { effectiveOutside } from "../../core/outsideRange";
import { shownText } from "../../services/windowNotices";
import { clampCrop, toCropMode, toStretchMode } from "../../core/crop";
import { activeCrop, effectiveStyle } from "../../core/layerStyle";
import type { AppContext } from "../context";
import "../mp-float-window";
import type { MpFloatWindow } from "../mp-float-window";
import { isRepainted } from "../registry";
import { buildPaletteBar, gradientCss, paletteColors } from "./paletteBar";
import { renderUnits, unitLabel, unitStyles } from "../tooltip";
import {
  COMMIT_DELAY_MS,
  debounce,
  handleAria,
  handlePositions,
  keyHandle,
  moveHandle,
  nearestHandle,
  pointerToPosition,
  trackRange,
  type Range,
  type Which,
} from "./paletteWindow";
import {
  canStyle,
  checkManualCrop,
  checkManualRange,
  kelvinRange,
  paletteChoices,
  resetPatch,
  sliderBounds,
} from "./styleLogic";

const fmt = (n: number) => String(Number(n.toPrecision(6)));

const TIP_DELAY_MS = 300;
const TIP_ID = "handle-tip";
/** Height the tooltip needs above a handle (text line, padding and the 4px offset). */
const TIP_ROOM = 32;

interface HandleTip {
  which: Which;
  /** Viewport px: horizontal centre of the handle, and where the tooltip sits (above, or below when there is no room). */
  x: number;
  top: number | null;
  bottom: number | null;
}

interface Drag {
  which: Which;
  /** Pointer position minus handle position when grabbed, so the handle does not jump. */
  offset: number;
}

export class MpPaletteWindow extends MpElement {
  static override properties = {
    ...MpElement.properties,
    uid: {},
    cfg: { attribute: false },
    trigger: { attribute: false },
    draft: { state: true },
    error: { state: true },
    tipFor: { state: true },
    tip: { state: true },
    cropChoice: { state: true },
  };
  /** The layer instance being edited; the window closes if it is removed. */
  declare uid: string;
  declare cfg: LayerConfig;
  declare trigger: HTMLElement | null;
  /** The range while a drag or key press is waiting to reach the store. */
  declare draft: Range | null;
  declare error: string;
  /** The handle whose tooltip is wanted (shown once `tip` has a position), or null. */
  declare tipFor: Which | null;
  declare tip: HandleTip | null;
  /** The "When narrowing the range" choice made in this window; null = follow the layer (crop set = Crop). */
  declare cropChoice: boolean | null;
  private tipTimer = 0;
  private drag: Drag | null = null;
  private closing = false;

  /** Trailing debounce of the store update, so a drag is not one tile request per pixel. */
  private commitRange = debounce((uid: string, range: Range, asCrop: boolean) => {
    this.ctx.store.update((s) => {
      if (!asCrop) return updateLayer(s, uid, { range });
      const inst = s.layers.find((l) => l.uid === uid);
      const cfg = this.cfg;
      if (!inst || !cfg) return s;
      return updateLayer(s, uid, { crop: clampCrop(range, effectiveStyle(cfg, inst).range) ?? undefined });
    });
    if (this.uid === uid) this.draft = null;
  }, COMMIT_DELAY_MS);

  constructor() {
    super();
    this.uid = "";
    this.trigger = null;
    this.draft = null;
    this.error = "";
    this.tipFor = null;
    this.tip = null;
    this.cropChoice = null;
  }

  protected override watches(n: AppState, p: AppState): boolean {
    if (n.layers === p.layers) return false;
    if (!n.layers.some((l) => l.uid === this.uid)) queueMicrotask(() => this.close());
    return true;
  }

  protected override watchesSources(): boolean {
    return true;
  }

  /** The layer as the service now drawing it sees it: decides which controls can work. */
  private get drawn(): LayerConfig {
    return this.ctx.active.cfgFor(this.cfg, { uid: this.uid });
  }

  protected override willUpdate(changed: Map<PropertyKey, unknown>): void {
    super.willUpdate(changed);
    if (changed.has("uid") && changed.get("uid") !== undefined) {
      // Retargeted: finish the old layer's pending change, then start clean.
      this.commitRange.flush();
      this.draft = null;
      this.error = "";
      this.cropChoice = null;
      this.hideTip();
    }
  }

  protected override updated(changed: Map<PropertyKey, unknown>): void {
    super.updated(changed);
    // Keep the tooltip on its handle (the value, and so the position, change while dragging).
    if (this.tipFor) this.placeTip(this.tipFor);
    else if (this.tip) this.tip = null;
  }

  private placeTip(which: Which): void {
    const h = this.renderRoot.querySelector<HTMLElement>(`[data-handle="${which}"]`);
    if (!h) return;
    const r = h.getBoundingClientRect();
    // Above the handle only when it clears the window's own content area (not just the viewport), so it
    // never sits on the title bar; otherwise below.
    const content = this.renderRoot.querySelector<HTMLElement>(".body")?.getBoundingClientRect().top ?? 0;
    const above = r.top - TIP_ROOM >= Math.max(content, 0);
    const f = this.ctx.scope.frame();
    const next: HandleTip = {
      which,
      x: Math.round(Math.min(Math.max(r.left - f.left + r.width / 2, 48), f.width - 48)),
      top: above ? null : Math.round(r.bottom - f.top + 4),
      bottom: above ? Math.round(f.top + f.height - r.top + 4) : null,
    };
    const t = this.tip;
    if (!t || t.which !== next.which || t.x !== next.x || t.top !== next.top || t.bottom !== next.bottom)
      this.tip = next;
  }

  /** Show the tooltip for a handle, after `delay` ms (0 = now). */
  private showTip(which: Which, delay: number): void {
    window.clearTimeout(this.tipTimer);
    if (delay <= 0) this.tipFor = which;
    else this.tipTimer = window.setTimeout(() => (this.tipFor = which), delay);
  }

  private hideTip(): void {
    window.clearTimeout(this.tipTimer);
    this.tipFor = null;
  }

  /** Esc: the first press only hides a tooltip that is showing; the window's own Esc handler sees it as handled. */
  private onBodyKey(e: KeyboardEvent): void {
    if (e.key === "Escape" && this.tipFor) {
      e.preventDefault();
      this.hideTip();
    }
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    window.clearTimeout(this.tipTimer);
    this.commitRange.flush();
  }

  private instance(): LayerInstance | undefined {
    return this.state.layers.find((l) => l.uid === this.uid);
  }

  private get win(): MpFloatWindow | null {
    return this.renderRoot.querySelector<MpFloatWindow>("mp-float-window");
  }

  /** Put focus in the window: the Minimum handle, the first thing most people want. */
  focusWindow(): void {
    void this.updateComplete.then(() => {
      const w = this.win;
      void w?.updateComplete.then(() =>
        this.renderRoot.querySelector<HTMLElement>('[data-handle="min"]')?.focus(),
      );
    });
  }

  /** Dock the window beside the drawer again (every open and retarget does). */
  redock(): void {
    this.win?.redock();
  }

  close(): void {
    if (this.closing) return;
    this.closing = true;
    this.commitRange.flush();
    const t = this.trigger;
    this.remove();
    if (t?.isConnected) t.focus();
  }

  // ---------- changes ----------

  /** We paint the pixels, so values outside the range can be left out or coloured. */
  private get repainted(): boolean {
    return isRepainted(this.ctx.registry, this.drawn);
  }

  /** Everything the handles need to know right now. */
  private geometry() {
    const inst = this.instance();
    if (!inst) return null;
    const st = effectiveStyle(this.cfg, inst);
    const canCrop = this.repainted;
    const crop = activeCrop(this.drawn, inst, canCrop);
    const cropMode = canCrop && (this.cropChoice ?? crop !== null);
    // In crop mode the handles edit the crop window on a track that is the (fixed) colour range.
    if (cropMode)
      return {
        inst,
        st,
        canCrop,
        cropMode,
        range: this.draft ?? crop ?? st.range,
        b: { min: st.range[0], max: st.range[1] },
      };
    return {
      inst,
      st,
      canCrop,
      cropMode,
      range: this.draft ?? st.range,
      b: sliderBounds(this.cfg, st.range),
    };
  }

  private setDraft(range: Range): void {
    this.draft = range;
    this.error = "";
    this.commitRange(this.uid, range, this.geometry()?.cropMode ?? false);
  }

  private patch(p: Partial<LayerInstance>): void {
    this.ctx.store.update((s) => updateLayer(s, this.uid, p));
  }

  private onTrackDown(e: PointerEvent): void {
    const g = this.geometry();
    if (!g || e.button !== 0) return;
    const track = e.currentTarget as HTMLElement;
    const rect = track.getBoundingClientRect();
    const pos = pointerToPosition(e.clientX, rect.left, rect.width);
    const grabbed = (e.target as HTMLElement).closest<HTMLElement>("[data-handle]")?.dataset["handle"] as
      Which | undefined;
    const which = grabbed ?? nearestHandle(pos, g.range, g.b, g.st.scale);
    const at = handlePositions(g.range, g.b, g.st.scale)[which === "min" ? 0 : 1];
    this.drag = { which, offset: grabbed ? pos - at : 0 };
    this.showTip(which, 0);
    track.setPointerCapture(e.pointerId);
    this.renderRoot.querySelector<HTMLElement>(`[data-handle="${which}"]`)?.focus();
    if (!grabbed) this.dragTo(e, track);
  }

  private dragTo(e: PointerEvent, track: HTMLElement): void {
    const g = this.geometry();
    if (!g || !this.drag) return;
    const rect = track.getBoundingClientRect();
    const pos = pointerToPosition(e.clientX, rect.left, rect.width) - this.drag.offset;
    this.setDraft(moveHandle(this.drag.which, pos, g.range, g.b, g.st.scale));
  }

  private onTrackMove(e: PointerEvent): void {
    if (this.drag) this.dragTo(e, e.currentTarget as HTMLElement);
  }

  private onTrackUp(): void {
    if (!this.drag) return;
    const which = this.drag.which;
    this.drag = null;
    const h = this.renderRoot.querySelector<HTMLElement>(`[data-handle="${which}"]`);
    if (!h?.matches(":hover") && !h?.matches(":focus-visible")) this.hideTip();
    this.commitRange.flush();
  }

  private onHandleKey(e: KeyboardEvent, which: Which): void {
    const g = this.geometry();
    if (!g || e.altKey || e.ctrlKey || e.metaKey) return;
    const next = keyHandle(which, e.key, e.shiftKey, g.range, g.b, g.st.scale);
    if (!next) return;
    e.preventDefault();
    this.showTip(which, 0);
    this.setDraft(next);
  }

  private onManual(): void {
    const field = (n: string) => this.renderRoot.querySelector<HTMLInputElement>(`[data-field="${n}"]`);
    const g = this.geometry();
    if (!g) return;
    const texts: [string, string] = [field("min")?.value ?? "", field("max")?.value ?? ""];
    const res = g.cropMode
      ? checkManualCrop(...texts, g.st.range, g.st.scale)
      : checkManualRange(...texts, g.st.scale);
    if (!res.ok) {
      this.error = res.error;
      return;
    }
    this.error = "";
    this.commitRange.cancel();
    this.draft = null;
    this.patch(g.cropMode ? { crop: clampCrop(res.range, g.st.range) ?? undefined } : { range: res.range });
  }

  private onScale(scale: ScaleType): void {
    const g = this.geometry();
    if (!g) return;
    if (scale === "log" && g.st.range[0] <= 0) {
      this.error = "A log scale needs a minimum above 0. Raise the minimum first.";
      this.requestUpdate(); // put the radio back
      return;
    }
    this.error = "";
    this.commitRange.flush();
    this.patch({ scale });
  }

  private onReset(): void {
    this.commitRange.cancel();
    this.draft = null;
    this.error = "";
    this.cropChoice = null;
    this.patch(resetPatch());
  }

  /** Stretch ⇄ Crop. The handles stay where they are; what changes is how colours map onto them. */
  private onCropChoice(crop: boolean): void {
    const g = this.geometry();
    if (!g || g.cropMode === crop) return;
    this.commitRange.cancel();
    this.draft = null;
    this.error = "";
    this.cropChoice = crop;
    if (crop) {
      const s = this.cfg.style;
      const dflt: Range = s?.min != null && s?.max != null ? [s.min, s.max] : g.st.range;
      const next = toCropMode(g.range, dflt);
      this.patch({ range: next.range, crop: clampCrop(next.crop, next.range) ?? undefined });
    } else {
      this.patch(toStretchMode(g.range));
    }
  }

  // ---------- render ----------

  /** "Stretch colours" (the colour range follows the handles) or "Crop" (colours stay, the handles cut). */
  private renderCropChoice(canCrop: boolean, cropMode: boolean) {
    if (!canCrop) return nothing;
    const opts: [boolean, string][] = [
      [false, "Stretch colours"],
      [true, "Crop (keep colours)"],
    ];
    return html`<fieldset
      class="scale crop-choice"
      data-tip="Stretch spreads the whole palette over the narrower range. Crop keeps the colours where they are and hides values outside the handles."
    >
      <legend>When narrowing the range</legend>
      ${opts.map(
        ([crop, label]) =>
          html`<label class="radio"
            ><input
              type="radio"
              name="crop-choice"
              .checked=${live(cropMode === crop)}
              @change=${() => this.onCropChoice(crop)}
            />
            ${label}</label
          >`,
      )}
    </fieldset>`;
  }

  /** "Below minimum" / "Above maximum": what the server draws outside the colour range (hosts that support it). */
  protected renderOutsideRange(inst: LayerInstance): unknown {
    if (!this.repainted) return nothing;
    if (this.geometry()?.cropMode)
      return html`<p class="muted crop-note">Values outside the crop are not drawn.</p>`;
    const cur = effectiveOutside(this.cfg, inst);
    const opts: [OutsideMode, string][] = [
      ["default", "Black (server default)"],
      ["extend", "Palette end colour"],
      ["transparent", "Transparent"],
    ];
    const group = (side: "below" | "above", legend: string) =>
      html`<fieldset class="outside" data-outside=${side}>
        <legend>${legend}</legend>
        ${opts.map(
          ([mode, label]) =>
            html`<label class="radio"
              ><input
                type="radio"
                name=${`outside-${side}`}
                .checked=${live(cur[side] === mode)}
                @change=${() => this.patch({ outside: { ...cur, [side]: mode } })}
              />
              ${label}</label
            >`,
        )}
      </fieldset>`;
    return html`<div class="outside-row">
      ${group("below", "Below minimum")} ${group("above", "Above maximum")}
    </div>`;
  }

  /** Small cap beside an end of the bar showing what is drawn outside the range there. */
  private renderCap(side: "below" | "above", inst: LayerInstance, colors: string[]) {
    if (!this.repainted || this.geometry()?.cropMode) return nothing;
    const mode = effectiveOutside(this.cfg, inst)[side];
    const end = (side === "below" ? colors[0] : colors[colors.length - 1]) ?? "#000000";
    const cls = mode === "transparent" ? "cap checker" : "cap";
    const bg = mode === "extend" ? end : mode === "default" ? "#000000" : "";
    return html`<span
      class="${cls} ${side}"
      aria-hidden="true"
      style=${bg ? `background:${bg}` : ""}
    ></span>`;
  }

  private renderBar(g: NonNullable<ReturnType<MpPaletteWindow["geometry"]>>) {
    const { st, range, b } = g;
    const units = this.cfg.style?.units;
    const crop = g.cropMode;
    const palette = paletteFor(this.ctx.config.palettes, st.palette);
    const input = {
      palette,
      scale: st.scale,
      units,
      glossary: this.ctx.config.units,
      ...(this.cfg.style?.bands ? { bands: this.cfg.style.bands } : {}),
    };
    const mid = buildPaletteBar({ ...input, range: crop ? st.range : range, crop: crop ? range : undefined });
    const axis = buildPaletteBar({ ...input, range: trackRange(b, st.scale) });
    const colors = paletteColors(palette);
    const [lo, hi] = handlePositions(range, b, st.scale).map((p) => p / 10) as [number, number];
    const handle = (which: Which) => {
      const a = handleAria(which, range, b, st.scale, units);
      const at = which === "min" ? lo : hi;
      return html`<div
        class="handle"
        data-handle=${which}
        role="slider"
        tabindex="0"
        aria-label=${a.label}
        aria-orientation="horizontal"
        aria-valuemin=${fmt(a.min)}
        aria-valuemax=${fmt(a.max)}
        aria-valuenow=${fmt(a.now)}
        aria-valuetext=${a.text}
        aria-describedby=${TIP_ID}
        style=${`left:${at}%;z-index:${which === "min" && lo > 50 ? 3 : 2}`}
        @keydown=${(e: KeyboardEvent) => this.onHandleKey(e, which)}
        @pointerenter=${(e: PointerEvent) => {
          if (e.pointerType === "mouse" && !this.drag) this.showTip(which, TIP_DELAY_MS);
        }}
        @pointerleave=${(e: PointerEvent) => {
          if (
            e.pointerType === "mouse" &&
            !this.drag &&
            !(e.currentTarget as HTMLElement).matches(":focus-visible")
          )
            this.hideTip();
        }}
        @focus=${(e: FocusEvent) => {
          if ((e.currentTarget as HTMLElement).matches(":focus-visible")) this.showTip(which, 0);
        }}
        @blur=${() => this.hideTip()}
      ></div>`;
    };
    return html`<div class="bar-wrap" role="group" aria-label=${mid?.ariaLabel ?? "Palette bar"}>
      <div
        class="track"
        @pointerdown=${(e: PointerEvent) => this.onTrackDown(e)}
        @pointermove=${(e: PointerEvent) => this.onTrackMove(e)}
        @pointerup=${() => this.onTrackUp()}
        @pointercancel=${() => this.onTrackUp()}
      >
        ${this.renderCap("below", g.inst, colors)}${this.renderCap("above", g.inst, colors)}
        <div class="bar" aria-hidden="true">
          ${
            crop
              ? html`<div
                    class="seg"
                    style=${`left:0;width:100%;background-image:${gradientCss(colors, input.bands)}`}
                  ></div>
                  <div class="seg cut" style=${`left:0;width:${lo}%`}></div>
                  <div class="seg cut" style=${`left:${hi}%;width:${100 - hi}%`}></div>`
              : html`<div
                    class="seg"
                    style=${`left:0;width:${lo}%;background:${colors[0] ?? "var(--mp-surface-3)"}`}
                  ></div>
                  <div
                    class="seg"
                    style=${`left:${lo}%;width:${hi - lo}%;background-image:${mid?.gradient ?? "none"}`}
                  ></div>
                  <div
                    class="seg"
                    style=${`left:${hi}%;width:${100 - hi}%;background:${colors[colors.length - 1] ?? "var(--mp-surface-3)"}`}
                  ></div>`
          }
        </div>
        ${handle("min")} ${handle("max")}
      </div>
      <div
        id=${TIP_ID}
        class="tip"
        role="tooltip"
        ?data-show=${this.tip !== null && this.tipFor !== null}
        style=${
          this.tip
            ? `left:${this.tip.x}px;${this.tip.top !== null ? `top:${this.tip.top}px` : `bottom:${this.tip.bottom}px`}`
            : ""
        }
      >
        ${this.tipFor ? handleAria(this.tipFor, range, b, st.scale, units).text : ""}
      </div>
      ${
        axis
          ? html`<div class="axis" aria-hidden="true">
                <span class="tick" style="left:0">${axis.minLabel}</span>
                ${axis.ticks.map((t) => html`<span class="tick" style=${`left:${(t.pos * 100).toFixed(2)}%`}>${t.label}</span>`)}
                <span class="tick" style="left:100%">${axis.maxLabel}</span>
              </div>
              ${axis.units ? html`<div class="units" aria-hidden="true">${unitLabel(axis.units, axis.unitsName)}</div>` : nothing}`
          : nothing
      }
    </div>`;
  }

  override render() {
    const g = this.geometry();
    if (!g || !this.cfg) return nothing;
    const { inst, st, range } = g;
    const units = this.cfg.style?.units;
    const choices = paletteChoices(this.ctx.config.palettes, st.palette);
    const k = kelvinRange(range, units);
    const pin = this.pinOf(inst);
    const heading = `Palette: ${this.cfg.title}${pin ? ` (${pin})` : ""}`;
    return html`<mp-float-window
      window-id="palette"
      .ctx=${this.ctx}
      .heading=${heading}
      close-label="Close palette editor"
      .spec=${resolveWindow(this.ctx.config.app, "palette")}
      .trigger=${this.trigger}
      @close=${(e: Event) => {
        e.preventDefault();
        this.close();
      }}
    >
      ${canStyle(this.cfg, this.drawn, this.repainted) ? this.renderControls(g, inst, st.palette, choices, range, units, k, st.scale) : this.renderCannot()}
    </mp-float-window>`;
  }

  /** The window that a pinned layer shows. */
  private pinOf(inst: LayerInstance): string | null {
    return this.cfg && inst.when ? shownText(this.cfg, inst, this.state, this.ctx.active) : null;
  }

  private renderCannot() {
    const name = serviceOf(this.ctx.config, this.drawn)?.shortName ?? "another service";
    return html`<p class="muted cannot">
      ${name} is drawing this layer with its own colours, so the palette and range can't be changed now.
    </p>`;
  }

  private renderControls(
    g: NonNullable<ReturnType<MpPaletteWindow["geometry"]>>,
    inst: LayerInstance,
    palette: string,
    choices: ReturnType<typeof paletteChoices<PaletteConfig>>,
    range: Range,
    units: string | undefined,
    k: ReturnType<typeof kelvinRange>,
    scale: ScaleType,
  ) {
    return html`<div class="body" @keydown=${(e: KeyboardEvent) => this.onBodyKey(e)}>
      ${
        inst.when
          ? html`<p class="study muted">
              Study copy pinned to <span class="badge">${this.pinOf(inst)}</span>
            </p>`
          : nothing
      }
      ${this.renderBar(g)}
      <fieldset class="palettes">
        <legend>Palette</legend>
        <div class="grid">
          ${choices.map(
            (p) =>
              html`<button
                type="button"
                class="palette-btn"
                data-palette=${p.id}
                aria-pressed=${p.id === palette}
                @click=${() => this.patch({ palette: p.id })}
              >
                <span
                  class="swatch"
                  aria-hidden="true"
                  style=${`background:linear-gradient(90deg,${paletteColors(p).join(",")})`}
                ></span>
                <span>${p.title}</span>
              </button>`,
          )}
        </div>
      </fieldset>
      <fieldset class="manual">
        <legend>
          Data
          range${units ? html` <span class="muted">(${renderUnits(this.ctx.config, units, { focusable: true })})</span>` : nothing}
        </legend>
        <div class="row">
          <label
            >Min
            <input
              data-field="min"
              type="text"
              inputmode="decimal"
              .value=${live(fmt(range[0]))}
              @change=${() => this.onManual()}
            />
          </label>
          <label
            >Max
            <input
              data-field="max"
              type="text"
              inputmode="decimal"
              .value=${live(fmt(range[1]))}
              @change=${() => this.onManual()}
            />
          </label>
        </div>
        ${
          k
            ? html`<dl class="conv" aria-label="Range in other temperature units">
                <dt>Celsius</dt>
                <dd>${k.c}</dd>
                <dt>Fahrenheit</dt>
                <dd>${k.f}</dd>
              </dl>`
            : nothing
        }
      </fieldset>
      <p class="err" role="alert">${this.error}</p>
      <fieldset class="scale">
        <legend>Scale</legend>
        ${(["linear", "log"] as const).map(
          (s) =>
            html`<label class="radio"
              ><input
                type="radio"
                name="scale"
                .checked=${live(scale === s)}
                @change=${() => this.onScale(s)}
              />
              ${s === "linear" ? "Linear" : "Logarithmic"}</label
            >`,
        )}
      </fieldset>
      ${this.renderCropChoice(g.canCrop, g.cropMode)} ${this.renderOutsideRange(inst)}
      <div class="actions">
        <button type="button" class="btn" data-act="reset" @click=${() => this.onReset()}>Reset</button>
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
        z-index: 40;
        pointer-events: none;
      }
      p {
        margin: 0;
      }
      fieldset {
        margin: 0;
        padding: 0;
        border: 0;
        min-inline-size: 0;
      }
      legend {
        padding: 0;
        margin-block-end: 4px;
        font-size: 12px;
        font-weight: 600;
      }
      .body {
        display: grid;
        gap: 14px;
        align-content: start;
        padding: 12px 14px 16px;
      }
      .study {
        font-size: 12px;
      }
      /* The palette bar with its two range handles. */
      .track {
        position: relative;
        block-size: 56px;
        margin-inline: 22px;
        touch-action: none;
        cursor: pointer;
      }
      .bar {
        position: absolute;
        inset-inline: 0;
        inset-block: 10px;
        border: 1px solid var(--mp-fg-muted);
        border-radius: 6px;
        overflow: hidden;
        forced-color-adjust: none;
      }
      .cap {
        position: absolute;
        inset-block: 18px;
        inline-size: 12px;
        border: 1px solid var(--mp-fg-muted);
        forced-color-adjust: none;
      }
      .cap.below {
        inset-inline-start: -18px;
        border-radius: 4px 0 0 4px;
      }
      .cap.above {
        inset-inline-end: -18px;
        border-radius: 0 4px 4px 0;
      }
      .checker {
        background: repeating-conic-gradient(#999 0 25%, #fff 0 50%) 50% / 8px 8px;
      }
      .outside-row {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
        gap: 10px 16px;
      }
      .outside {
        display: grid;
      }
      .seg {
        position: absolute;
        inset-block: 0;
      }
      /* Crop mode: the part of the colour range that is cut off. */
      .seg.cut {
        background: repeating-conic-gradient(#999 0 25%, #fff 0 50%) 50% / 8px 8px;
        opacity: 0.85;
      }
      .crop-note {
        font-size: 12px;
      }
      .handle {
        position: absolute;
        inset-block-start: 0;
        block-size: 56px;
        inline-size: 28px;
        margin-inline-start: -14px;
        cursor: ew-resize;
        touch-action: none;
      }
      .handle::after {
        content: "";
        position: absolute;
        inset-block: 2px;
        inset-inline: 7px;
        background: var(--mp-surface);
        border: 2px solid var(--mp-fg);
        border-radius: 5px;
        box-shadow: var(--mp-shadow);
      }
      .handle:focus-visible {
        outline: none;
      }
      .handle:focus-visible::after {
        outline: 3px solid var(--mp-focus);
        outline-offset: 2px;
      }
      /* Fixed to the viewport so the window's scroll area cannot clip it; placed from the handle's box. */
      .tip {
        position: fixed;
        z-index: 1000;
        transform: translateX(-50%);
        padding: 4px 8px;
        border-radius: 6px;
        font-size: 12px;
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
        background: var(--mp-fg);
        color: var(--mp-bg);
        box-shadow: var(--mp-shadow);
        pointer-events: none;
        visibility: hidden;
        opacity: 0;
      }
      .tip[data-show] {
        visibility: visible;
        opacity: 1;
      }
      @media (prefers-reduced-motion: no-preference) {
        .tip[data-show] {
          transition: opacity 0.12s;
        }
      }
      .axis {
        position: relative;
        block-size: 18px;
        margin-inline: 22px;
        font-size: 12px;
        line-height: 18px;
        color: var(--mp-fg-muted);
        font-variant-numeric: tabular-nums;
      }
      .tick {
        position: absolute;
        inset-block-start: 0;
        transform: translateX(-50%);
        white-space: nowrap;
      }
      .units {
        margin-inline: 22px;
        font-size: 12px;
        color: var(--mp-fg-muted);
        text-align: end;
      }
      /* Palette picker. */
      .grid {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(120px, 1fr));
        gap: 6px;
      }
      .palette-btn {
        display: grid;
        gap: 4px;
        padding: 5px;
        border: 1px solid var(--mp-border);
        border-radius: 8px;
        text-align: start;
        font-size: 12px;
      }
      .palette-btn:hover {
        background: var(--mp-hover);
      }
      .palette-btn[aria-pressed="true"] {
        border-color: var(--mp-accent);
        background: var(--mp-accent-bg);
      }
      .palette-btn .swatch {
        block-size: 12px;
        border-radius: 3px;
        forced-color-adjust: none;
      }
      /* Manual range and scale. */
      .manual .row {
        display: flex;
        flex-wrap: wrap;
        gap: 8px 12px;
      }
      .manual label {
        display: grid;
        gap: 2px;
        font-size: 12px;
      }
      .manual input {
        inline-size: 12ch;
      }
      .scale {
        display: flex;
        flex-wrap: wrap;
        gap: 4px 16px;
      }
      .scale legend,
      .outside legend {
        inline-size: 100%;
      }
      .radio {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        min-block-size: 28px;
      }
      .cannot {
        margin: 0;
        padding: 12px;
      }
      .err {
        color: var(--mp-error);
        font-size: 12px;
        min-block-size: 0;
      }
      .err:empty {
        display: none;
      }
      /* Right under the Min / Max boxes, as their equivalents in °C and °F. */
      .conv {
        margin: 6px 0 0;
        display: grid;
        grid-template-columns: auto 1fr;
        gap: 0 12px;
        font-size: 12px;
      }
      .conv dt {
        color: var(--mp-fg-muted);
      }
      .conv dd {
        margin: 0;
        font-variant-numeric: tabular-nums;
      }
      .actions {
        display: flex;
        justify-content: flex-end;
      }
      @media (pointer: coarse), (max-width: 640px) {
        .handle {
          inline-size: 44px;
          margin-inline-start: -22px;
        }
        .handle::after {
          inset-inline: 15px;
        }
        .track,
        .axis,
        .units {
          margin-inline: 28px;
        }
        .palette-btn,
        .btn,
        .manual input {
          min-block-size: 44px;
        }
        .radio {
          min-block-size: 44px;
        }
      }
    `,
  ];
}

customElements.define("mp-palette-window", MpPaletteWindow);

/** Open the palette window for an instance, or retarget the one that is open. */
export function showPaletteWindow(
  ctx: AppContext,
  inst: LayerInstance,
  cfg: LayerConfig,
  trigger?: HTMLElement,
): void {
  const { root } = ctx.scope;
  if (ctx.scope.signal.aborted) return; // the portal went while this module loaded
  let w = root.querySelector<MpPaletteWindow>("mp-palette-window");
  if (!w) {
    w = document.createElement("mp-palette-window") as MpPaletteWindow;
    w.ctx = ctx;
    root.append(w);
  }
  const retarget = w.isConnected && w.uid !== "";
  w.uid = inst.uid;
  w.cfg = cfg;
  w.trigger = trigger ?? null;
  if (retarget) w.redock();
  w.focusWindow();
}
