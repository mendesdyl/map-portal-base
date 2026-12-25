// When to move a layer on to its next service (pure: no OpenLayers, no DOM). layerSync draws what a
// ChainRun asks for and feeds it what the current handle reports. See "Fallback services" in CLAUDE.md.
import { covers, nextIndex } from "../core/sourceChain";
import type { FallbackPolicy, IsoDate, LayerConfig } from "../core/types";
import type { SourceStatus } from "../services/activeSources";
import { REQUEST_LIMIT_MS } from "../services/request";
import type { StatusMessage } from "../services/status";
import type { TileHealth } from "./registry";

export const DEFAULT_FAILURES = 3;
/** How long enough refusals wait for the tiles that are still on their way. */
export const HEAR_OUT_MS = 2000;
/** How long a layer keeps skipping its own source before asking it again. */
export const PRIMARY_RETRY_MS = 5 * 60_000;

/** How a layer's own source gave up: it answered that it has nothing, or it did not answer in time. */
export type Failure = "refused" | "silent";

interface LayerMemory {
  /** Dates on which the layer's own source gave up, with no success since. */
  failed: Map<IsoDate, Failure>;
  failedAt: number;
  lastWorked: number | null;
  /** Chain positions the user has already been told about. */
  told: Set<number>;
}

/** What this session has learnt about each layer's services, by layer id. */
export interface FallbackMemory {
  /** Where to start for a date; a newly added layer always asks its own source first. */
  startIndex(cfg: LayerConfig, date: IsoDate, added: boolean): number;
  primaryFailed(id: string, date: IsoDate, how: Failure): void;
  worked(id: string, index: number): void;
  /** True the first time only: a switch is announced once, not for every date. */
  announce(id: string, index: number): boolean;
}

/**
 * Whether asking a layer's own source for `date` would be wasted. The own source comes first, so only when
 * it already gave up on this date, when it left two dates unanswered (it is down), or when it refused two
 * earlier dates: files appear in date order, so a later one is missing too, but an older one may well exist.
 */
function skipOwnSource(failed: ReadonlyMap<IsoDate, Failure>, date: IsoDate): boolean {
  if (failed.has(date)) return true;
  const dates = [...failed];
  return (
    dates.filter(([, how]) => how === "silent").length >= 2 || dates.filter(([d]) => d < date).length >= 2
  );
}

export function createFallbackMemory(now: () => number = () => Date.now()): FallbackMemory {
  const layers = new Map<string, LayerMemory>();
  const of = (id: string): LayerMemory => {
    let m = layers.get(id);
    if (!m) layers.set(id, (m = { failed: new Map(), failedAt: 0, lastWorked: null, told: new Set() }));
    return m;
  };
  return {
    startIndex(cfg, date, added) {
      const m = of(cfg.id);
      if (added || m.lastWorked === null || !skipOwnSource(m.failed, date)) return 0;
      if (now() - m.failedAt >= PRIMARY_RETRY_MS) return 0;
      return covers(cfg, m.lastWorked, date) ? m.lastWorked : 0;
    },
    primaryFailed(id, date, how) {
      const m = of(id);
      m.failed.set(date, how);
      m.failedAt = now();
    },
    worked(id, index) {
      const m = of(id);
      if (index === 0) {
        m.failed.clear();
        m.lastWorked = null;
      } else m.lastWorked = index;
    },
    announce(id, index) {
      const m = of(id);
      if (m.told.has(index)) return false;
      m.told.add(index);
      return true;
    },
  };
}

/** What one handle reports. Once the run has moved past that handle, its reports are ignored. */
export interface Report {
  alive(): boolean;
  /** True while every service has failed: the handle's messages and clears are withheld. */
  muted(): boolean;
  health(result: TileHealth): void;
  /** Returns true when the message should reach the status bar. */
  status(msg: StatusMessage): boolean;
  /** The handle has nothing pending (it cleared its status). */
  idle(): void;
}

export interface ChainHooks {
  /** Replace what is drawn with the service at `index`. Throws when it can't be built. */
  draw(index: number, report: Report): void;
  state(index: number, status: SourceStatus): void;
  /** A fallback answered for the first time for this layer. */
  switched(index: number): void;
  /** Nothing has data. `noData` is the last such message a service sent, if any. */
  exhausted(noData: StatusMessage | null, error: Error | null): void;
  /** Remove the "no data" notice: the date changed, or the layer's own source answered after all. */
  cleared(): void;
}

export interface ChainOptions {
  cfg: LayerConfig;
  memory: FallbackMemory;
  policy?: FallbackPolicy | undefined;
  date: IsoDate;
  visible: boolean;
  /** The service at `index` is known to miss this day (it may answer with another one). */
  lacks?: ((cfg: LayerConfig, index: number, date: IsoDate) => boolean) | undefined;
  hooks: ChainHooks;
}

export class ChainRun {
  index = 0;
  status: SourceStatus = "trying";
  private date: IsoDate;
  private visible: boolean;
  /** Tiles answered and refused since the last date, style or source change. */
  private ok = 0;
  private fail = 0;
  /** Tiles asked for in that time. Cancelled ones are never answered, so this only says when to wait. */
  private asked = 0;
  /** True while tiles are being waited for. */
  private pending = false;
  private tried = new Set<number>();
  private noData: StatusMessage | null = null;
  private error: Error | null = null;
  private generation = 0;
  private building = false;
  private giveUp = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private hearingOut: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly o: ChainOptions) {
    this.date = o.date;
    this.visible = o.visible;
  }

  /** Draw for the first time. */
  start(): void {
    this.go(this.startIndex(true));
  }

  /**
   * The date or time changed: begin the chain again. True when that replaced the handle; false when
   * the caller should update the current one.
   */
  changeDate(date: IsoDate): boolean {
    if (this.status === "failed") this.o.hooks.cleared();
    this.date = date;
    this.tried.clear();
    this.noData = this.error = null;
    const next = this.startIndex(false);
    if (next !== this.index) {
      this.go(next);
      return true;
    }
    this.resetCounts();
    this.setStatus("trying");
    return false;
  }

  /** Palette, range, scale or crop changed: the chain position stays, the counting starts again. */
  restyle(): void {
    if (this.status !== "failed") this.resetCounts();
  }

  setVisible(visible: boolean): void {
    if (visible === this.visible) return;
    this.visible = visible;
    if (visible) this.arm();
    else {
      this.disarm();
      this.stopHearingOut();
    }
  }

  dispose(): void {
    this.generation++;
    this.disarm();
    this.stopHearingOut();
  }

  private startIndex(added: boolean): number {
    const i = this.o.memory.startIndex(this.o.cfg, this.date, added);
    return i > 0 && this.lacks(i) ? 0 : i;
  }

  private lacks(index: number): boolean {
    return this.o.lacks?.(this.o.cfg, index, this.date) ?? false;
  }

  private resetCounts(): void {
    this.ok = this.fail = this.asked = 0;
    this.pending = false;
    this.disarm();
    this.stopHearingOut();
  }

  private setStatus(status: SourceStatus): void {
    this.status = status;
    this.o.hooks.state(this.index, status);
  }

  private arm(): void {
    if (this.timer !== null || !this.visible || !this.pending || this.ok > 0 || this.status === "failed")
      return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.moveOn("silent");
    }, this.o.policy?.timeoutMs ?? REQUEST_LIMIT_MS);
  }

  private disarm(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }

  private stopHearingOut(): void {
    if (this.hearingOut !== null) clearTimeout(this.hearingOut);
    this.hearingOut = null;
  }

  /**
   * Enough tiles were refused to move on. Imagery with gaps refuses some tiles too, and which answer comes
   * first is chance, so the tiles that are still on their way get a moment to prove the service has something.
   */
  private refused(): void {
    if (this.asked <= this.fail) this.moveOn();
    else
      this.hearingOut ??= setTimeout(
        () => this.moveOn(),
        Math.min(HEAR_OUT_MS, this.o.policy?.timeoutMs ?? REQUEST_LIMIT_MS),
      );
  }

  private report(): Report {
    const generation = this.generation;
    const alive = () => generation === this.generation;
    return {
      alive,
      muted: () => this.status === "failed",
      health: (result) => {
        if (alive()) this.onHealth(result);
      },
      status: (msg) => alive() && this.onStatus(msg),
      idle: () => {
        if (alive()) this.onIdle();
      },
    };
  }

  private onHealth(result: TileHealth): void {
    if (result === "request") {
      this.asked++;
      // A new tile: give the service the full time again.
      this.pending = true;
      this.disarm();
      this.arm();
      return;
    }
    if (result === "ok") {
      this.ok++;
      this.disarm();
      this.stopHearingOut();
      if (this.status === "ok") return;
      const recovered = this.status === "failed";
      this.o.memory.worked(this.o.cfg.id, this.index);
      this.setStatus("ok");
      if (recovered) this.o.hooks.cleared();
      if (this.index > 0 && this.o.memory.announce(this.o.cfg.id, this.index))
        this.o.hooks.switched(this.index);
      return;
    }
    if (this.status === "failed") return;
    this.fail++;
    if (this.ok === 0 && this.fail >= (this.o.policy?.failures ?? DEFAULT_FAILURES)) this.refused();
    else {
      // An answer is progress: the silence is counted from here.
      this.disarm();
      this.arm();
    }
  }

  private onIdle(): void {
    this.pending = false;
    this.disarm();
    // Everything asked for has been refused (cancelled tiles are not counted as refusals).
    if (this.status !== "failed" && this.ok === 0 && this.fail > 0) this.moveOn();
  }

  private onStatus(msg: StatusMessage): boolean {
    if (this.status === "failed") return false;
    if (msg.level === "busy") {
      this.pending = true;
      this.arm();
      return true;
    }
    if ((msg.noData || msg.level === "error") && this.ok === 0) {
      if (msg.noData) this.noData = msg;
      this.moveOn();
      // A message that offers an action (such as entering a key) must still reach the user.
      return Boolean(msg.action);
    }
    return true;
  }

  private pick(): number | null {
    const { cfg } = this.o;
    for (const from of [this.index, 0]) {
      let i = nextIndex(cfg, from, this.date);
      while (i !== null && (this.tried.has(i) || this.lacks(i))) i = nextIndex(cfg, i, this.date);
      if (i !== null) return i;
    }
    // Started further down the chain (memory): the layer's own source has not been asked yet.
    return this.tried.has(0) ? null : 0;
  }

  private moveOn(how: Failure = "refused"): void {
    if (this.building) {
      this.giveUp = true;
      return;
    }
    this.disarm();
    this.stopHearingOut();
    if (this.index === 0) this.o.memory.primaryFailed(this.o.cfg.id, this.date, how);
    this.tried.add(this.index);
    const next = this.pick();
    if (next === null) this.exhaust();
    else this.go(next);
  }

  private go(index: number): void {
    this.generation++;
    this.index = index;
    this.resetCounts();
    this.giveUp = false;
    this.setStatus("trying");
    this.building = true;
    try {
      this.o.hooks.draw(index, this.report());
    } catch (e) {
      this.error = e as Error;
      this.giveUp = true;
    }
    this.building = false;
    if (this.giveUp) {
      this.giveUp = false;
      this.moveOn();
    }
  }

  /** Back to the layer's own source, so it can recover, and say there is no data. */
  private exhaust(): void {
    const redraw = this.index !== 0;
    if (redraw) this.generation++;
    this.index = 0;
    this.resetCounts();
    this.setStatus("failed");
    if (redraw) {
      try {
        this.o.hooks.draw(0, this.report());
      } catch (e) {
        this.error = e as Error;
      }
    }
    this.o.hooks.exhausted(this.noData, this.error);
  }
}
