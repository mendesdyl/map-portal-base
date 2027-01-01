// Measures the shell's grid and puts aside what there is no room for (room.ts decides). What it decides is in two
// attributes for the styles: `data-aside`, the parts that are not shown, on the shell and on the portal's element (for
// OpenLayers' controls), and `data-squeeze` on the shell. All in one go before the page is painted, so nothing flickers.
//
// The message under the pointer stays where it is: a room in which it moves does not fit, unless there is no other.
import type { MpStatus } from "./mp-status";
import { FIRST, makeRoom, type Part, type Room } from "./room";

/** Sent by a part of the shell that has drawn itself again and may be higher or lower now. */
export const ROOM_EVENT = "mp-room";

/** The date bar, or what a feature brought in its place. As specific as one tag, for the styles. */
export const TIME_BAR = ":is(mp-datebar, mp-time-control)";

/** Where each part is, to see whether the user is in it. */
const PLACE: readonly [part: Part, selector: string][] = [
  ["zoom", ".ol-zoom"],
  ["tools", "mp-map-tools"],
  ["legend", "mp-legend"],
  ["offer", "mp-notices"],
  ["notices", "mp-notices"],
  ["nodata", "mp-nodata-notice"],
  ["pill", TIME_BAR],
];

/** What shrinks and scrolls: from which level on, and what it keeps at least, in px. */
const SHRINKS: readonly [selector: string, level: number, least: number][] = [
  ["mp-notices", 1, 44],
  ["mp-nodata-notice", 1, 44],
  [TIME_BAR, 2, 88],
  ["mp-legend", 2, 88],
];
/** Notices that the user opened shrink with all else that is open. */
const OPENED_LEVEL = 2;
const PARTS = `.cluster, mp-map-tools, mp-status, mp-nodata-notice, ${TIME_BAR}, mp-legend, mp-attribution`;
/** What can be scrolled in the parts. */
const SCROLLERS = ".list, .stack, .fields, .rows";

const NOTHING: Readonly<Room> = { aside: new Set(), squeeze: 0 };

export class RoomKeeper {
  private readonly shell: HTMLElement;
  private readonly portal: HTMLElement;
  private frame = 0;
  private opened: ReadonlySet<Part> = new Set();
  private aside: ReadonlySet<Part> = new Set();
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
      ...(this.shell.shadowRoot?.querySelectorAll(".groups, .drawer-body") ?? []),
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
  private inUse(): Set<Part> {
    const parts = PLACE.filter(([, at]) => this.find(at)?.matches(":focus-within")).map(([part]) => part);
    if (this.find(`${TIME_BAR}:not([collapsed])`)) parts.push("pill");
    if (this.find("mp-legend:not([collapsed], [closed])")) parts.push("legend");
    if (this.shell.hasAttribute("notices-open")) parts.push("notices");
    return new Set(parts);
  }

  private status(): MpStatus | null {
    return this.find("mp-status") as MpStatus | null;
  }

  /** How far the message under the pointer is from where it was, in px: more than 0 is above it. */
  private drift(): { x: number; y: number } {
    const under = this.status()?.under;
    const box = under && this.status()?.boxOf(under.id);
    if (!under || !box) return { x: 0, y: 0 };
    return box.height ? { x: under.left - box.left, y: under.top - box.top } : { x: 0, y: Infinity }; // it is aside
  }

  /** Puts it back there: the list scrolls, or leaves some room before or after it. False when that is not enough. */
  private hold(): boolean {
    this.letGo();
    if (!this.status()?.under) return true;
    this.scrollBack();
    const { y } = this.drift();
    if (Math.abs(y) > 1 && Number.isFinite(y))
      this.shell.style.setProperty(y > 0 ? "--mp-before" : "--mp-after", `${Math.abs(y)}px`);
    return this.inPlace();
  }

  private inPlace(): boolean {
    const { x, y } = this.drift();
    return Math.abs(y) <= 1 && Math.abs(x) <= 12; // a scroll bar may come beside it
  }

  private letGo(): void {
    for (const side of ["--mp-before", "--mp-after"]) this.shell.style.removeProperty(side);
  }

  private scrollBack(): void {
    const list = this.status()?.list();
    const { y } = this.drift();
    if (list && Math.abs(y) > 1 && Number.isFinite(y)) list.scrollTop -= y;
  }

  settle = (): void => {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    if (!this.shell.isConnected || !this.shell.clientHeight) return;
    this.opened = this.inUse();
    const putBack = this.keepPlaces();
    const status = this.status();
    status?.removeAttribute("row");
    this.fit(putBack);
    if (status?.needsRow) {
      // The count of the messages out of view gets a line, unless that takes some of a message or a part with it.
      const [seen, aside] = [status.seen(), this.aside];
      status.setAttribute("row", "");
      this.fit(putBack);
      const now = status.seen();
      const less = this.over() > 1 || [...seen].some(([m, px]) => (now.get(m) ?? 0) < px - 1);
      if (less || [...this.aside].some((p) => !aside.has(p) && !FIRST.includes(p))) {
        status.removeAttribute("row");
        this.fit(putBack);
      }
    }
    status?.count();
    const list = status?.list();
    status?.toggleAttribute("crowded", Boolean(list && list.scrollHeight > list.clientHeight + 1));
    if (!this.inPlace()) status?.stands(); // it could not stay
    // Asked for, a notice may still have no room.
    const open = this.shell.hasAttribute("notices-open") && !this.aside.has("notices");
    this.find(".bell")?.setAttribute("aria-expanded", String(open));
  };

  /** Finds the room, and leaves what scrolls where it was. */
  private fit(putBack: () => void): void {
    this.shell.style.removeProperty("--mp-said-max");
    const fits = (r: Room) => {
      this.apply(r);
      // What the user opens counts for more than the place of a message.
      if (this.status()?.under && [...r.aside].some((p) => this.opened.has(p))) return false;
      return this.hold() && this.over() <= 1;
    };
    if (fits(NOTHING))
      this.shell.removeAttribute("notices-open"); // it is shown anyway
    else this.make(fits);
    putBack();
    this.scrollBack();
  }

  private make(fits: (room: Room) => boolean): void {
    this.apply(NOTHING);
    // Never more than it needs.
    for (const [at, , least] of SHRINKS) {
      const el = this.find(at);
      el?.style.setProperty("--mp-least", `${Math.min(least, el.offsetHeight)}px`);
    }
    const { aside, squeeze } = makeRoom(fits, this.opened);
    if (squeeze < 3) return;
    // Too little even so: the messages scroll. The one under the pointer still stays where it is if that can be.
    if (this.status()?.under) {
      const icons = new Set([...aside].filter((p) => p !== "rail")); // without them all moves to the side
      for (const parts of [icons, aside]) {
        this.apply({ aside: parts, squeeze });
        if (this.scrollSaid()) return;
      }
      this.shell.style.removeProperty("--mp-said-max");
    }
    const room = makeRoom((r) => {
      this.apply(r);
      this.letGo();
      return this.over() <= 1;
    }, this.opened);
    if (room.squeeze === 3 && !this.scrollSaid()) this.letGo();
  }

  /** The list of messages takes what is left and scrolls in it. False when that is too little, or moves one. */
  private scrollSaid(): boolean {
    const most = (px: number) =>
      this.shell.style.setProperty("--mp-said-max", `${Math.max(60, Math.floor(px))}px`);
    const left = () => (this.status()?.list()?.offsetHeight ?? 0) - this.over();
    this.letGo();
    most(left());
    // What keeps a message in its place takes some of it.
    if (this.hold() && this.over() <= 1) return true;
    most(left());
    return this.hold() && this.over() <= 1;
  }

  private apply({ aside, squeeze }: Room): void {
    this.aside = new Set(aside);
    const names = [...aside].join(" ");
    for (const el of [this.shell, this.portal])
      if (el.dataset["aside"] !== names) el.dataset["aside"] = names;
    const level = String(squeeze);
    if (this.shell.dataset["squeeze"] !== level) this.shell.dataset["squeeze"] = level;
    // These two only leave out a part of what they show.
    this.status()?.toggleAttribute("terse", aside.has("brief"));
    const notices = this.find("mp-notices");
    notices?.toggleAttribute("terse", aside.has("offer"));
    const says = Boolean(notices?.hasAttribute("says"));
    const asked = this.shell.hasAttribute("notices-open");
    this.shell.toggleAttribute("data-bell", says && (asked || aside.has("notices")));
    const opened = this.opened.has("notices");
    for (const [at, level] of SHRINKS) {
      const from = at === "mp-notices" && opened ? OPENED_LEVEL : level;
      this.find(at)?.toggleAttribute("squeezed", squeeze >= from);
    }
    this.status()?.toggleAttribute("squeezed", squeeze > 2);
  }

  /** How much higher the rows of the grid are than the portal, in px. */
  private over(): number {
    const { gridTemplateRows, paddingBlockStart, paddingBlockEnd } = getComputedStyle(this.shell);
    const rows = [...gridTemplateRows.matchAll(/([\d.]+)px/g)].reduce((sum, [, px]) => sum + Number(px), 0);
    return rows + parseFloat(paddingBlockStart) + parseFloat(paddingBlockEnd) - this.shell.clientHeight;
  }
}
