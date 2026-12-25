import { describe, expect, it } from "vitest";
import {
  placePopover,
  planSteps,
  resolveStep,
  resolveTarget,
  spotRect,
  type TourStep,
  type TreeNode,
} from "./tour";

/** A fake tree: `sel` matches children by their `name`; `shadow` is the node's shadow root. */
interface Fake extends TreeNode {
  name: string;
  hidden?: boolean;
}
function node(name: string, kids: Fake[] = [], shadow: Fake | null = null, hidden = false): Fake {
  return {
    name,
    hidden,
    shadowRoot: shadow,
    querySelectorAll(sel: string) {
      return kids.filter((k) => k.name === sel);
    },
  };
}

describe("resolveTarget", () => {
  const btn = node("button");
  const hiddenBtn = node("button", [], null, true);
  const inner = node("shadow", [btn]);
  const app = node("mp-app", [], inner);
  const doc = node("document", [app]);

  it("walks selectors through shadow roots", () => {
    expect(resolveTarget(doc, ["mp-app", "button"])).toBe(btn);
  });
  it("searches the element itself when it has no shadow root", () => {
    const light = node("div", [btn]);
    expect(resolveTarget(node("d", [light]), ["div", "button"])).toBe(btn);
  });
  it("returns null for a missing segment, an empty path or a bad selector", () => {
    expect(resolveTarget(doc, ["mp-app", "nope"])).toBeNull();
    expect(resolveTarget(doc, ["nope", "button"])).toBeNull();
    expect(resolveTarget(doc, [])).toBeNull();
    const bad: TreeNode = {
      querySelectorAll() {
        throw new Error("SyntaxError");
      },
    };
    expect(resolveTarget(bad, ["[["])).toBeNull();
  });
  it("tries each match and takes the first usable one", () => {
    const root = node("r", [hiddenBtn, btn]);
    expect(resolveTarget(root, ["button"], (e) => !(e as Fake).hidden)).toBe(btn);
    expect(resolveTarget(node("r", [hiddenBtn]), ["button"], (e) => !(e as Fake).hidden)).toBeNull();
  });
  it("tries every match of an intermediate selector", () => {
    const a = node("host", [], node("s", [hiddenBtn]));
    const b = node("host", [], node("s", [btn]));
    expect(resolveTarget(node("r", [a, b]), ["host", "button"], (e) => !(e as Fake).hidden)).toBe(btn);
  });
  it("falls back to the next path of a step", () => {
    const root = node("r", [btn]);
    expect(resolveStep(root, { target: ["missing"], fallback: [["button"]] })).toBe(btn);
    expect(resolveStep(root, { target: ["missing"] })).toBeNull();
  });
});

describe("planSteps", () => {
  const mk = (id: string, extra: Partial<TourStep> = {}): TourStep => ({
    id,
    title: id,
    text: id,
    target: [id],
    ...extra,
  });
  const env = (usable: string[], panels: string[] = [], off: string[] = []) => ({
    moduleOn: (m: string) => !off.includes(m),
    panelExists: (id: string) => panels.includes(id),
    targetUsable: (s: TourStep) => usable.includes(s.id),
  });

  it("drops steps whose target is missing or hidden, keeping the order", () => {
    const steps = [mk("a"), mk("b"), mk("c")];
    expect(planSteps(steps, env(["a", "c"])).map((s) => s.id)).toEqual(["a", "c"]);
  });
  it("drops steps of a module that is turned off", () => {
    const steps = [mk("a", { module: "toolkit" }), mk("b")];
    expect(planSteps(steps, env(["a", "b"], [], ["toolkit"])).map((s) => s.id)).toEqual(["b"]);
  });
  it("keeps an action step whose panel exists even though its target is not there yet", () => {
    const steps = [mk("a", { action: { openPanel: "layers" } }), mk("b", { action: { openPanel: "gone" } })];
    expect(planSteps(steps, env([], ["layers"])).map((s) => s.id)).toEqual(["a"]);
  });
  it("keeps a closePanel step", () => {
    expect(planSteps([mk("a", { action: { closePanel: true } })], env([])).map((s) => s.id)).toEqual(["a"]);
  });
});

describe("placePopover", () => {
  const vp = { w: 1000, h: 700 };
  const pop = { w: 300, h: 150 };
  it("goes below when it fits", () => {
    const p = placePopover({ x: 400, y: 100, w: 100, h: 40 }, pop, vp);
    expect(p.side).toBe("bottom");
    expect(p.y).toBe(154);
    expect(p.x).toBe(300);
  });
  it("goes above a target near the bottom", () => {
    const p = placePopover({ x: 400, y: 640, w: 100, h: 40 }, pop, vp);
    expect(p.side).toBe("top");
    expect(p.y).toBe(640 - 14 - 150);
  });
  it("goes to the right of a tall target on the left edge", () => {
    const p = placePopover({ x: 8, y: 8, w: 44, h: 690 }, pop, vp);
    expect(p.side).toBe("right");
    expect(p.x).toBe(66);
  });
  it("stays on screen at every corner", () => {
    for (const t of [
      { x: 0, y: 0, w: 20, h: 20 },
      { x: 980, y: 0, w: 20, h: 20 },
      { x: 0, y: 680, w: 20, h: 20 },
      { x: 980, y: 680, w: 20, h: 20 },
      { x: 0, y: 0, w: 1000, h: 700 },
    ]) {
      const p = placePopover(t, pop, vp);
      expect(p.x).toBeGreaterThanOrEqual(8);
      expect(p.y).toBeGreaterThanOrEqual(8);
      expect(p.x + pop.w).toBeLessThanOrEqual(vp.w - 8);
      expect(p.y + pop.h).toBeLessThanOrEqual(vp.h - 8);
    }
  });
  it("copes with a popover bigger than the viewport", () => {
    const p = placePopover({ x: 0, y: 0, w: 10, h: 10 }, { w: 500, h: 500 }, { w: 300, h: 300 });
    expect(p.x).toBe(8);
    expect(p.y).toBe(8);
  });
});

describe("spotRect", () => {
  it("pads and clips to the viewport", () => {
    expect(spotRect({ x: 2, y: 2, w: 10, h: 10 }, { w: 100, h: 100 })).toEqual({ x: 0, y: 0, w: 16, h: 16 });
    expect(spotRect({ x: 90, y: 90, w: 20, h: 20 }, { w: 100, h: 100 })).toEqual({
      x: 86,
      y: 86,
      w: 14,
      h: 14,
    });
  });
});
