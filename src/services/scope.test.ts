// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { createScope, PORTAL_ATTRIBUTE, type Scope } from "./scope";

function portal(id: string): Scope {
  const root = document.createElement("div");
  root.setAttribute(PORTAL_ATTRIBUTE, id);
  root.append(document.createElement("button"));
  document.body.append(root);
  return createScope(root, new AbortController().signal);
}
afterEach(() => document.body.replaceChildren());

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
  it("gives an event outside every portal to the first one on the page", () => {
    const scopes = [portal(""), portal("second")];
    expect(heardBy(document.body, scopes)).toEqual([true, false]);
    scopes[0]!.root.remove();
    expect(heardBy(document.body, scopes)).toEqual([false, true]);
  });
});
