// @vitest-environment happy-dom
// A portal that the page around it moves to another place: every element leaves the page and comes back. What listened
// before listens again, and what changed meanwhile is caught up with.
import MapBrowserEvent from "ol/MapBrowserEvent";
import OlFeature from "ol/Feature";
import { expect, it } from "vitest";
import { HERE, held, kindOf, settle, start, startKind } from "../fixtures/dataPortal";
import type { AppContext } from "../index";
import { userDataTools } from "../map/userData";
import { dayWindow } from "../time/window";
import type { MpUserDataPopup } from "./tools/mp-userdata-popup";

const root = () => document.querySelector("mp-app")!.shadowRoot!;
const part = <T extends Element>(tag: string) => root().querySelector<T>(tag)!;
const shown = (tag: string) =>
  [...part(tag).shadowRoot!.children]
    .filter((el) => el.tagName !== "STYLE")
    .map((el) => el.textContent?.replace(/\s+/g, " ").trim())
    .join(" ");
/** Takes the portal out, lets something happen, and puts it elsewhere. */
async function move(meanwhile: () => void = () => {}) {
  const mount = document.querySelector("mp-app")!.closest("body > div, main > div")!;
  mount.remove();
  meanwhile();
  document.body.appendChild(document.createElement("main")).append(mount);
  await settle();
}
/** A click on something of the user's own. */
function clickMine({ map }: AppContext) {
  const { data } = userDataTools(map)!;
  const { id } = data.add({
    title: "Mine",
    kind: "geojson",
    data: { type: "FeatureCollection", features: [] },
  });
  const feature = new OlFeature({ name: "Alpha" });
  const layer = { get: (key: string) => (key === "userLayerId" ? id : undefined) };
  map.map.forEachFeatureAtPixel = ((_pixel: unknown, fn: (f: unknown, l: unknown) => void) =>
    fn(feature, layer)) as never;
  const press = new PointerEvent("pointerup");
  const event = new MapBrowserEvent("singleclick", map.map, press);
  event.pixel = [1, 1];
  event.coordinate = [0, 0];
  map.map.dispatchEvent(event);
}
const escape = () => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));

it("a click on something of the user's own still opens its box, and Escape closes it", async () => {
  const { ctx } = await start([]);
  await move();
  clickMine(ctx);
  await settle();
  expect(shown("mp-userdata-popup")).toContain("Alpha");
  await move();
  expect(shown("mp-userdata-popup"), "it is still open").toContain("Alpha");
  escape();
  await settle();
  expect(part<MpUserDataPopup>("mp-userdata-popup").hits).toEqual([]);
});

it("the notice about a day without data follows what is said now", async () => {
  const { ctx } = await start([]);
  const layerId = ctx.store.get().layers[0]!.uid;
  const say = (day: string) =>
    ctx.status.push({
      level: "error",
      text: `none on ${day}`,
      uid: layerId,
      noData: { layerId: "Beside", when: dayWindow(day) },
    });
  say("2026-12-10");
  await settle();
  expect(shown("mp-nodata-notice")).toContain("10 Dec 2026");
  await move(() => say("2026-12-08"));
  expect(shown("mp-nodata-notice")).toContain("8 Dec 2026");
  say("2026-12-05");
  await settle();
  expect(shown("mp-nodata-notice")).toContain("5 Dec 2026");
  ctx.status.clearFor(layerId);
  await settle();
  expect(shown("mp-nodata-notice")).toBe("");
});

it("a box that is still asking gets its answer, and Escape closes it", async () => {
  const kind = kindOf("kml");
  const give = held();
  const { popup, click, says, finds } = await startKind(kind);
  click();
  await says("Checking Data…");
  await move();
  await says("Checking Data…");
  give(kind.answer(HERE));
  await finds("Alpha");
  escape();
  expect(popup.point).toBeNull();
});
