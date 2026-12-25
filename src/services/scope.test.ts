// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { createScope, PORTAL_ATTRIBUTE, type Scope } from "./scope";

function portal(id: string): Scope {
  const root = document.createElement("div");
  root.setAttribute(PORTAL_ATTRIBUTE, id);
  root.append(document.createElement("button"));
  document.body.append(root);
  return createScope(root, new AbortController().signal);
}
afterEach(() => document.body.replaceChildren());

describe("frame", () => {
  it("is the portal's own box in the window", () => {
    const { root, frame } = portal("");
    root.getBoundingClientRect = () => new DOMRect(640, 20, 600, 400);
    expect(frame()).toEqual({ left: 640, top: 20, width: 600, height: 400 });
  });
});

/** Which of the portals hear a key press on `target`. */
function heardBy(target: Element, scopes: Scope[]): boolean[] {
  let result: boolean[] = [];
  const listen = (e: Event) => (result = scopes.map((s) => s.hears(e)));
  window.addEventListener("keydown", listen, { once: true });
  target.dispatchEvent(new KeyboardEvent("keydown", { key: "l", bubbles: true, composed: true }));
  return result;
}

describe("hears", () => {
  it("is true for the portal an event happened in, and only for that one", () => {
    const scopes = [portal(""), portal("second")];
    expect(heardBy(scopes[1]!.root.querySelector("button")!, scopes)).toEqual([false, true]);
    expect(heardBy(scopes[0]!.root.querySelector("button")!, scopes)).toEqual([true, false]);
  });
  it("sees through shadow roots", () => {
    const scopes = [portal(""), portal("second")];
    const inner = scopes[1]!.root
      .appendChild(document.createElement("div"))
      .attachShadow({ mode: "open" })
      .appendChild(document.createElement("button"));
    expect(heardBy(inner, scopes)).toEqual([false, true]);
  });
  it("gives an event outside every portal to the one last pressed or focused", () => {
    const scopes = [portal(""), portal("second")];
    const press = (el: Element) =>
      el.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, composed: true }));
    press(scopes[1]!.root); // plain content: the focus goes nowhere
    expect(heardBy(document.body, scopes)).toEqual([false, true]);
    scopes[0]!.root.querySelector("button")!.focus();
    expect(heardBy(document.body, scopes)).toEqual([true, false]);
    press(scopes[1]!.root);
    // A press elsewhere on the page changes nothing.
    press(document.body);
    expect(heardBy(document.body, scopes)).toEqual([false, true]);
    // When that portal goes, the first one on the page is next.
    scopes[1]!.root.remove();
    expect(heardBy(document.body, scopes.slice(0, 1))).toEqual([true]);
  });
  it("takes the focus out of another portal, also when the press leaves it where it was", () => {
    const scopes = [portal(""), portal("second")];
    const button = (i: number) => scopes[i]!.root.querySelector("button")!;
    const [one, two] = [button(0), button(1)];
    one.focus();
    two.addEventListener("pointerdown", (e) => e.preventDefault()); // e.g. the start of a drag
    two.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(document.body);
    two.focus();
    two.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    expect(document.activeElement).toBe(two);
    // Also when the focus is in a component: the element itself is what has to let go of it.
    const host = scopes[0]!.root.appendChild(document.createElement("div"));
    const inner = host.attachShadow({ mode: "open" }).appendChild(document.createElement("button"));
    inner.focus();
    const blurred = vi.spyOn(inner, "blur");
    two.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    expect(blurred).toHaveBeenCalledOnce();
    expect(document.activeElement).toBe(document.body);
  });
  it("gives an event outside every portal to the first one when none was used", () => {
    const scopes = [portal(""), portal("second")];
    expect(heardBy(document.body, scopes)).toEqual([true, false]);
    scopes[0]!.root.remove();
    expect(heardBy(document.body, scopes)).toEqual([false, true]);
  });
});
