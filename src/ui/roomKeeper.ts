// Measures the shell's grid and puts aside what there is no room for (room.ts decides). What it decides is in two
// attributes for the styles: `data-aside`, the parts that are not shown, on the shell and on the portal's element (for
// OpenLayers' controls), and `data-squeeze` on the shell. All in one go before the page is painted, so nothing flickers.
import { makeRoom, type Part, type Room } from "./room";

/** Sent by a part of the shell that has drawn itself again and may be higher or lower now. */
export const ROOM_EVENT = "mp-room";

/** Where each part is, to see whether the user is in it. */
const PLACE: readonly [part: Part, selector: string][] = [
  ["zoom", ".ol-zoom"],
  ["tools", "mp-map-tools"],
  ["legend", "mp-legend"],
  ["offer", "mp-notices"],
  ["notices", "mp-notices"],
  ["nodata", "mp-nodata-notice"],
  ["pill", "mp-datebar"],
];

/** What shrinks and scrolls: from which level on, and what it keeps at least, in px. */
const SHRINKS: readonly [selector: string, level: number, least: number][] = [
  ["mp-notices", 1, 44],
  ["mp-nodata-notice", 1, 44],
  ["mp-datebar", 2, 88],
  ["mp-legend", 2, 88],
];
const PARTS = ".cluster, mp-map-tools, mp-status, mp-nodata-notice, mp-datebar, mp-legend, mp-attribution";
/** What can be scrolled in the parts. */
const SCROLLERS = ".list, .stack, .fields, .rows";

const NOTHING: Readonly<Room> = { aside: new Set(), squeeze: 0 };

export class RoomKeeper {
  private readonly shell: HTMLElement;
  private readonly portal: HTMLElement;
  private frame = 0;
  private readonly sizes = new ResizeObserver((all) => {
    // The parts change size by what is done here, so for them it waits: an observer must not feed itself.
    if (all.some((e) => e.target === this.shell)) this.settle();
    else this.frame ||= requestAnimationFrame(this.settle);
  });

  constructor(shell: HTMLElement, portal: HTMLElement) {
    this.shell = shell;
    this.portal = portal;
    shell.shadowRoot?.addEventListener(ROOM_EVENT, this.settle);
    shell.addEventListener(ROOM_EVENT, this.settle); // from what is in its slot
    this.sizes.observe(shell);
    for (const el of shell.shadowRoot?.querySelectorAll(PARTS) ?? []) this.sizes.observe(el);
  }

  stop(): void {
    this.sizes.disconnect();
    cancelAnimationFrame(this.frame);
    this.shell.shadowRoot?.removeEventListener(ROOM_EVENT, this.settle);
    this.shell.removeEventListener(ROOM_EVENT, this.settle);
  }

  private find(selector: string): HTMLElement | null {
    return (
      this.shell.shadowRoot?.querySelector<HTMLElement>(selector) ??
      this.portal.querySelector<HTMLElement>(selector)
    );
  }

  /** Trying a room out scrolls things back to their start. Returns what puts them where they were. */
  private keepPlaces(): () => void {
    const places = [
      ...(this.shell.shadowRoot?.querySelectorAll(".groups, .drawer-in, .drawer-body") ?? []),
      ...["mp-status", ...SHRINKS.map(([at]) => at)].flatMap((at) => [
        ...(this.find(at)?.shadowRoot?.querySelectorAll(SCROLLERS) ?? []),
      ]),
    ]
      .filter((el) => el.scrollTop || el.scrollLeft)
      .map((el) => [el, el.scrollLeft, el.scrollTop] as const);
    return () => {
      for (const [el, left, top] of places)
        if (el.scrollTop !== top || el.scrollLeft !== left) el.scrollTo({ left, top, behavior: "instant" });
    };
  }

  /** What the user opened, or is busy with. */
  private opened(): Set<Part> {
    const parts = PLACE.filter(([, at]) => this.find(at)?.matches(":focus-within")).map(([part]) => part);
    if (this.find("mp-datebar:not([collapsed])")) parts.push("pill");
    if (this.find("mp-legend:not([collapsed], [closed])")) parts.push("legend");
    return new Set(parts);
  }

  settle = (): void => {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    if (!this.shell.isConnected || !this.shell.clientHeight) return;
    const opened = this.opened();
    const putBack = this.keepPlaces();
    this.shell.style.removeProperty("--mp-said-max");
    this.apply(NOTHING);
    if (this.over() > 1) {
      // Never more than it needs.
      for (const [at, , least] of SHRINKS) {
        const el = this.find(at);
        el?.style.setProperty("--mp-least", `${Math.min(least, el.offsetHeight)}px`);
      }
      const room = makeRoom((r) => {
        this.apply(r);
        return this.over() <= 1;
      }, opened);
      if (room.squeeze > 2) {
        const said = this.find("mp-status")?.offsetHeight ?? 0;
        this.shell.style.setProperty("--mp-said-max", `${Math.max(60, Math.floor(said - this.over()))}px`);
      }
    }
    putBack();
  };

  private apply({ aside, squeeze }: Room): void {
    const names = [...aside].join(" ");
    for (const el of [this.shell, this.portal])
      if (el.dataset["aside"] !== names) el.dataset["aside"] = names;
    const level = String(squeeze);
    if (this.shell.dataset["squeeze"] !== level) this.shell.dataset["squeeze"] = level;
    // These two only leave out a part of what they show.
    this.find("mp-status")?.toggleAttribute("terse", aside.has("brief"));
    this.find("mp-notices")?.toggleAttribute("terse", aside.has("offer"));
    for (const [at, from] of SHRINKS) this.find(at)?.toggleAttribute("squeezed", squeeze >= from);
    this.find("mp-status")?.toggleAttribute("squeezed", squeeze > 2);
  }

  /** How much higher the rows of the grid are than the portal, in px. */
  private over(): number {
    const { gridTemplateRows, paddingBlockStart, paddingBlockEnd } = getComputedStyle(this.shell);
    const rows = [...gridTemplateRows.matchAll(/([\d.]+)px/g)].reduce((sum, [, px]) => sum + Number(px), 0);
    return rows + parseFloat(paddingBlockStart) + parseFloat(paddingBlockEnd) - this.shell.clientHeight;
  }
}
