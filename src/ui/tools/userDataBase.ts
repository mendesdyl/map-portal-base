// Base for components that show the user's own layers: re-renders when that store changes (it is not part
// of AppState, so MpElement's own subscription does not see it).
import { MpElement } from "../base";
import type { AppState } from "../../core/types";
import { userDataTools, type UserDataTools } from "../../map/userData";
import type { UserLayer } from "../../services/userDataStore";

export abstract class UserDataElement extends MpElement {
  private offUser: (() => void) | null = null;

  protected get tools(): UserDataTools | undefined {
    return this.ctx ? userDataTools(this.ctx.map) : undefined;
  }
  protected get userLayers(): UserLayer[] {
    return this.tools?.data.store.get().layers ?? [];
  }
  protected override watches(_next: AppState, _prev: AppState): boolean {
    return false;
  }

  protected override willUpdate(changed: Map<PropertyKey, unknown>): void {
    super.willUpdate(changed);
    this.bind();
  }
  override connectedCallback(): void {
    super.connectedCallback();
    this.bind();
    this.requestUpdate(); // catch up on changes made while detached
  }
  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.offUser?.();
    this.offUser = null;
  }
  private bind(): void {
    if (this.offUser || !this.isConnected) return;
    const t = this.tools;
    if (t) this.offUser = t.data.store.subscribe(() => this.requestUpdate());
  }
}
