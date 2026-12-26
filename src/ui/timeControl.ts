// A control for the time that a feature brings in the place of the date bar, through PortalApi.timeControl.
import type { AppContext } from "./context";

/** What the portal uses of the element. */
export interface TimeControlElement extends HTMLElement {
  /** Read the time from `ctx.store.get().when` and set it with `setWhen`, nowhere else: the address, the layers and the pill follow. */
  ctx?: AppContext;
  updateComplete?: Promise<unknown>;
}

/**
 * The portal does the rest as for the date bar: the surface it stands on, the button that retracts it and the pill with
 * the time that brings it back, the keys [ and ], and room for it in a small window, where it may have to scroll.
 */
export interface TimeControlDef {
  /** Custom element tag. The element gets `ctx`. Give it the width it would like; in a narrower portal it gets less. */
  tag: string;
  /** Loads the module that defines `tag` (a dynamic `import()`). */
  load?: () => Promise<unknown>;
  /** What the buttons call it, as in "Hide timeline" and "show timeline". Default: "time control". */
  name?: string;
}
