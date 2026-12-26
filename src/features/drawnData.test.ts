// @vitest-environment happy-dom
// What a click says about a layer that draws features from data it loads: "nothing here" is only true once the data
// is there. Every such type is tried beside a layer that answers at once, in a whole portal.
import { fromLonLat } from "ol/proj";
import { describe, expect, it, vi } from "vitest";
import {
  CORS,
  ELSEWHERE,
  HERE,
  KINDS,
  esri,
  geojson,
  held,
  kindOf,
  kml,
  layer,
  portals,
  service,
  settle,
  start,
  startKind,
} from "../fixtures/dataPortal";
import type { LonLat } from "../index";
import { userDataTools } from "../map/userData";
import { dayWindow } from "../time/window";

describe.each(KINDS)("a click on a layer of type $type", (kind) => {
  it("that could not load its data: says why, not that there is nothing", async () => {
    const asked: string[] = [];
    service.data = (url) => (asked.push(url), new Response("", { status: 500 }));
    const { click, text, says } = await startKind(kind);
    await settle();
    expect(asked.join()).toContain(kind.asks);
    click();
    await says(`Data: ${kind.why}`);
    expect(text()).toContain("Beside 7");
    expect(text()).not.toContain("Nothing here");
  });

  it("whose service never answers: says so, on the map too, and not that it is missing", async () => {
    service.data = () => new Promise(() => {});
    const app = { fallback: { failures: 3, timeoutMs: 100 } };
    const { ctx, click, says } = await startKind(kind, {}, undefined, app);
    if (!kind.type.startsWith("own")) {
      const said = () => ctx.status.list().map((e) => e.text.replace(" Trying again…", ""));
      expect(said()).toEqual(["Loading Data…"]);
      await vi.waitFor(() =>
        expect(said().join()).toMatch(/^Data: could not load \(nothing within 0.1 s\)\.?$/),
      );
    }
    click();
    await says("Data: the service did not answer (nothing within 0.1 s)");
  });

  it("that is still loading: is being checked until the data is there, then shows it", async () => {
    const give = held();
    const { click, text, says, finds } = await startKind(kind);
    await settle();
    click();
    await says("Beside 7");
    await settle();
    expect(text()).toContain("Checking Data…");
    expect(text()).not.toContain("Nothing here");
    give(kind.answer(HERE));
    await finds("Alpha");
    expect(text()).not.toMatch(/Checking|Nothing here/);
  });

  it("that is still loading: finds nothing here, or fails, only when that is known", async () => {
    let give = held();
    const first = await startKind(kind);
    await settle();
    first.click();
    await first.says("Checking Data…");
    give(kind.answer(ELSEWHERE));
    await first.says("Nothing here: Data");
    portals.splice(0).forEach((p) => p.dispose());
    localStorage.clear();

    give = held();
    const second = await startKind(kind);
    await settle();
    second.click();
    await second.says("Checking Data…");
    give(new Response("", { status: 500 }));
    await second.says(`Data: ${kind.why}`);
    expect(second.text()).not.toContain("Nothing here");
  });

  it("that has its data: shows what is here, and says when nothing is", async () => {
    service.data = () => kind.answer(HERE);
    const { popup, click, text, says, finds } = await startKind(kind);
    await settle();
    click();
    await finds("Alpha");
    expect(text()).not.toMatch(/Checking|Nothing here/);
    popup.close(false);
    click([12, 20]);
    await says("Nothing here: Data");
  });
});

describe("an area at a time", () => {
  const [byArea, users] = [kindOf("arcgis-featureserver"), kindOf("user")];
  /** Around `at`, 2,000 km each way. */
  const around = (at: LonLat) => {
    const [x = 0, y = 0] = fromLonLat(at);
    return [x - 2e6, y - 2e6, x + 2e6, y + 2e6];
  };

  it.each([byArea, users])("$type: a place is loading until the area around it is there", async (kind) => {
    service.data = () => kind.answer(ELSEWHERE);
    const { popup, show, click, text, says } = await startKind(kind, {}, around(ELSEWHERE));
    await settle();
    click(ELSEWHERE);
    await says("Alpha");
    popup.close(false);
    click(HERE); // on the map, but nobody has asked for it yet
    await says("Checking Data…");
    await settle();
    expect(text()).not.toContain("Nothing here");
    show(around(HERE));
    await says("Nothing here: Data");
    // What failed there does not count here, and the other way round.
    service.data = () => new Response("", { status: 500 });
    show(around([100, 60]));
    await settle();
    click([100, 60]);
    await says(`Data: ${kind.why}`);
    popup.close(false);
    click(HERE);
    await says("Nothing here: Data");
  });

  it.each([
    [byArea, esri(ELSEWHERE, { exceededTransferLimit: true })],
    [users, geojson(ELSEWHERE, { exceededTransferLimit: true })],
    [users, geojson(ELSEWHERE, { properties: { exceededTransferLimit: true } })],
  ])("$type: when only a part came, it does not say that the rest is empty", async (kind, part) => {
    service.data = () => part;
    const { popup, click, text, says } = await startKind(kind);
    await settle();
    click(HERE);
    await says("Data: only the first 1 features here are shown");
    expect(text()).not.toContain("Nothing here");
    popup.close(false);
    click(ELSEWHERE);
    await says("Alpha");
  });

  it("asks again after a failure, and then the new answer counts", async () => {
    service.data = () => new Response("", { status: 500 });
    const { popup, show, click, text, says, finds } = await startKind(byArea);
    await settle();
    const give = held();
    const clock = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 60_000); // not before a pause
    show();
    clock.mockRestore();
    click();
    await says("Checking Data…");
    give(byArea.answer(HERE));
    await finds("Alpha");
    popup.close(false);
    click(ELSEWHERE);
    await says("Nothing here: Data");
    expect(text()).not.toContain("did not answer");
  });
});

describe("the user's own layers", () => {
  it("one that is hidden is not asked, and not named", async () => {
    service.data = () => new Response("", { status: 500 });
    const { ctx, popup, click, text, says } = await startKind(kindOf("user"));
    const { data } = userDataTools(ctx.map)!;
    const { id } = data.store.get().layers[0]!;
    data.setVisible(id, false);
    await settle();
    click();
    await says("Beside 7");
    expect(text()).toBe("Beside 7");
    popup.close(false);
    data.setVisible(id, true);
    click();
    await says("Data: the service did not answer");
  });
});

describe("the message about a user's own service", () => {
  const user = kindOf("user");
  const said = ({ ctx }: Awaited<ReturnType<typeof startKind>>) => ctx.status.list().map((e) => e.text);

  it("says that it is tried again, and what the browser's refusal means", async () => {
    service.data = () => new Response("", { status: 500 });
    const portal = await startKind(user);
    await settle();
    expect(said(portal)).toEqual(["Data: could not load (HTTP 500). Trying again…"]);
    portals.splice(0).forEach((p) => p.dispose());
    localStorage.clear();

    service.data = () => Promise.reject(new TypeError("Failed to fetch"));
    const other = await startKind(user);
    await settle();
    const refused = "data.test does not let this site read it from the browser (no cross-origin permission).";
    const [text] = said(other);
    expect(text).toBe(`Data: ${refused} Download the file and drop it here instead. Trying again…`);
    other.click();
    await other.says(
      `Data: the service did not answer (${refused} Download the file and drop it here instead)`,
    );
  });
});

describe("a server that asks for a pause", () => {
  it("gets it from every layer of the portal, the user's own too", async () => {
    const asked: string[] = [];
    service.data = (url) => {
      asked.push(url);
      return new Response("", { status: 429, headers: { "retry-after": "60" } });
    };
    const { ctx, show, click, says } = await startKind(kindOf("arcgis-featureserver"));
    await settle();
    userDataTools(ctx.map)!.data.add({
      title: "Mine",
      kind: "arcgis-features",
      url: `${CORS}/Mine/FeatureServer`,
      layerId: 0,
    });
    show();
    await settle();
    expect(asked).toHaveLength(1);
    expect(ctx.status.list().map((e) => e.text)).toEqual([
      expect.stringMatching(
        /^Data: could not load \(HTTP 429\)\. The server asks for a pause until \d\d:\d\d UTC\.$/,
      ),
      expect.stringMatching(/^Mine: waiting\. The server asks for a pause until \d\d:\d\d UTC\.$/),
    ]);
    click();
    await says("Mine: the server asks for a pause");
  });
});

it("a file from a link that never comes is said not to have come", async () => {
  service.data = () => new Promise(() => {});
  const { ctx } = await start([], { fallback: { failures: 3, timeoutMs: 100 } });
  expect(await userDataTools(ctx.map)!.addUrl(`${CORS}/x.kml`)).toEqual({
    ok: false,
    error: "The server did not answer (nothing within 0.1 s).",
  });
});

describe("while a click waits", () => {
  const kmlKind = kindOf("kml");
  it("a layer that is taken off the map says so", async () => {
    held();
    const { ctx, click, says } = await startKind(kmlKind);
    click();
    await says("Checking Data…");
    ctx.store.update((s) => ({ ...s, layers: s.layers.filter((l) => l.id !== "Data") }));
    await says("Data: it is not on the map");
  });

  it("a user's layer that is removed says so", async () => {
    held();
    const { ctx, click, says } = await startKind(kindOf("user"));
    click();
    await says("Checking Data…");
    userDataTools(ctx.map)!.data.clear();
    await says("Data: it is not on the map");
  });

  it("the answer is that of the service that took over", async () => {
    const give: ((r: Response) => void)[] = [];
    service.data = () => new Promise((r) => give.push(r));
    const source = { type: "kml", url: `${CORS}/backup.kml`, format: "kml" };
    const { click, text, says, finds } = await startKind(kmlKind, {
      fallbacks: [{ service: "b", product: "p", source }],
    });
    click();
    await says("Checking Data…");
    give[0]!(new Response("", { status: 503 }));
    await vi.waitFor(() => expect(give).toHaveLength(2));
    await settle();
    expect(text()).toContain("Checking Data…");
    give[1]!(kml(HERE));
    await finds("Alpha");
    expect(text()).not.toContain("did not answer");
  });

  it("another date starts to load: the answer is of the date on the map", async () => {
    const give = new Map<string, (r: Response) => void>();
    service.data = (url) => new Promise((r) => give.set(url.slice(-12, -4), r));
    const dated = { ...kmlKind, source: { url: `${CORS}/{YYYYMMDD}.kml`, format: "kml" } };
    const { ctx, click, says } = await startKind(dated);
    ctx.store.update((s) => ({ ...s, when: dayWindow("2026-12-10") }));
    click();
    await says("Checking Data…");
    ctx.store.update((s) => ({ ...s, when: dayWindow("2026-12-09") }));
    give.get("20261210")!(kml(HERE)); // called off
    await settle();
    await says("Checking Data…");
    give.get("20261209")!(new Response("", { status: 404 }));
    await says("Data: no file for 2026-12-09");
  });

  it("a layer that never answers has failed after the time limit", async () => {
    held();
    const { click, says } = await start([layer("Data", { type: "own" }, { popup: { title: ["{name}"] } })], {
      fallback: { failures: 3, timeoutMs: 100 },
    });
    click();
    await says("Data: the service did not answer (nothing within 0.1 s)");
  });
});

describe("a layer of which nobody knows whether its data is there", () => {
  const silent = { type: "own-silent", asks: "/own.json", why: "", answer: geojson };
  it("shows what is drawn, and is left out where nothing is", async () => {
    service.data = () => geojson(HERE);
    const { popup, click, text, says, finds } = await startKind(silent);
    await settle();
    click();
    await finds("Alpha");
    popup.close(false);
    click([12, 20]);
    await says("No data at this point"); // of the layer beside it
    expect(text()).not.toContain("Data:");
    expect(text()).not.toContain("Nothing here");
  });

  it("is left out when its data did not come", async () => {
    for (const answer of [new Response("", { status: 500 }), Response.json({ error: { message: "No" } })]) {
      service.data = () => answer;
      const { click, text, says } = await startKind(silent);
      await settle();
      click();
      await says("Beside 7");
      expect(text()).toBe("Beside 7");
      portals.splice(0).forEach((p) => p.dispose());
    }
  });

  const pictures = {
    fallbacks: [
      { service: "b", product: "p", source: { type: "arcgis-mapserver", url: `${CORS}/x/MapServer` } },
    ],
  };
  it("a picture that took over from the drawn features: they were asked nothing", async () => {
    service.data = () => new Response("", { status: 503 });
    const { ctx, click, text, says } = await startKind(kindOf("kml"), pictures);
    await settle();
    expect(ctx.active.get(ctx.store.get().layers.find((l) => l.id === "Data")!.uid).index).toBe(1);
    click();
    await says("Beside 7");
    expect(text()).toBe("Beside 7");
  });

  it("a picture that takes over while a click waits", async () => {
    const give = held();
    const { click, text, says } = await startKind(kindOf("kml"), pictures);
    click();
    await says("Checking Data…");
    give(new Response("", { status: 503 }));
    await vi.waitFor(() => expect(text()).not.toContain("Checking"));
    expect(text()).toBe("Beside 7");
  });
});

describe("a layer that has nothing to load", () => {
  it("because the browser may not read its host: says that", async () => {
    service.data = () => new Response("", { status: 500 });
    for (const kind of [kindOf("arcgis-featureserver"), kindOf("kml")]) {
      const { url } = kind.source as { url: string };
      const source = { ...kind.source, url: url.replace("data.test", "closed.test") };
      const { click, says } = await startKind({ ...kind, source });
      click();
      await says("Data: The ");
      await says("does not allow browsers to read it");
      portals.splice(0).forEach((p) => p.dispose());
    }
  });

  it("because it could not be drawn at all: says that", async () => {
    const { click, says } = await start([
      layer("Data", { type: "nobody's" }, { popup: { title: ["{name}"] } }),
    ]);
    click();
    await says("Data: it is not on the map");
  });

  it("because it is not drawn at this zoom: is not mentioned", async () => {
    held();
    const { click, text, says } = await startKind(kindOf("arcgis-featureserver"), { minZoom: 5 });
    click();
    await says("Beside 7");
    await settle();
    expect(text()).toBe("Beside 7");
  });
});
