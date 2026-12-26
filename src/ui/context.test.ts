import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import type { PanelDef, PortalContext, ToolDef } from "../index";

// The compiler checks this list. A name more or less is a change of the public API: say so in the commit.
const PUBLIC: Record<keyof PortalContext, true> = {
  config: true,
  store: true,
  map: true,
  scope: true,
  shell: true,
  storage: true,
  status: true,
  report: true,
  active: true,
  display: true,
};

it("ARCHITECTURE.md names the public parts of the context", () => {
  const text = readFileSync("ARCHITECTURE.md", "utf8");
  const listed = /the type `PortalContext` has: ([^.]+)\./.exec(text)?.[1]?.match(/\w+(?=`)/g);
  expect(listed).toEqual(Object.keys(PUBLIC));
});

it("a tool, and the count on a panel's button, can be written against the public parts alone", () => {
  const run = (ctx: PortalContext) => void ctx.shell.openPanel("mine");
  const get = (_: unknown, ctx: PortalContext) => ctx.store.get().layers.length;
  const tool: ToolDef = { id: "mine", label: "Mine", icon: "info", run };
  const panel: PanelDef = {
    id: "mine",
    label: "Mine",
    icon: "info",
    tag: "my-panel",
    order: 1,
    count: { mode: "badge", get },
  };
  expect([tool.run, panel.count?.get]).toEqual([run, get]);
  // @ts-expect-error the cart is not public
  const cart = (ctx: PortalContext) => ctx.cart;
  expect(cart).toBeTypeOf("function");
});
