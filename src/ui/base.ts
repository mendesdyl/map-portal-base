// Base class for components: holds ctx and re-renders when the state slice it reads changes.
import { LitElement, type PropertyValues } from "lit";
import type { AppState } from "../core/types";
import type { AppContext } from "./context";
import { ROOM_EVENT } from "./roomKeeper";
import { sharedStyles } from "./styles";

export abstract class MpElement extends LitElement {
  static override properties = { ctx: { attribute: false } };
  static override styles = [...sharedStyles];
  declare ctx: AppContext;
  private unsub: (() => void) | null = null;
  /** The context it listens to. */
  private listensTo: AppContext | null = null;

  /** Override to limit re-renders to a slice of state. Default: any change. */
  protected watches(next: AppState, prev: AppState): boolean {
    return next !== prev;
  }

  /** Override to re-render when a layer moves to another service (`ctx.active`). */
  protected watchesSources(): boolean {
    return false;
  }

  /**
   * Override to listen to other things in `ctx` (the cart, the keys). Called each time the element is on the
   * page with its ctx; everything returned is undone when it leaves.
   */
  protected follow(): (() => void)[] {
    return [];
  }

  protected get state(): AppState {
    return this.ctx.store.get();
  }

  /** Nothing renders until the app context arrives (elements can upgrade before it is set). */
  protected override shouldUpdate(changed: PropertyValues): boolean {
    return Boolean(this.ctx) && super.shouldUpdate(changed);
  }

  protected override willUpdate(_changed: PropertyValues): void {
    if (this.ctx && this.ctx !== this.listensTo && this.isConnected) this.subscribe();
  }

  override connectedCallback(): void {
    super.connectedCallback();
    if (!this.ctx) return;
    this.subscribe();
    // A panel that was not showing, or a portal that was moved on the page. Nobody listened meanwhile, and what
    // `updated` watches or measures begins again there.
    if (this.hasUpdated) this.requestUpdate();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.unsub?.();
    this.unsub = this.listensTo = null;
  }

  /** For a part of the shell's grid that has drawn itself again: the shell looks whether everything still fits. */
  protected askForRoom(): void {
    this.dispatchEvent(new Event(ROOM_EVENT, { bubbles: true }));
  }

  private subscribe(): void {
    this.unsub?.();
    this.listensTo = this.ctx;
    const offStore = this.ctx.store.subscribe((n, p) => {
      if (this.watches(n, p)) this.requestUpdate();
    });
    const offSources = this.watchesSources()
      ? this.ctx.active?.subscribe(() => this.requestUpdate())
      : undefined;
    const others = this.follow();
    this.unsub = () => {
      offStore();
      offSources?.();
      others.forEach((off) => off());
    };
  }
}
