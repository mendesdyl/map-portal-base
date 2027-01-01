// What a browser itself reads: XML, archives and pictures. The bad answers that a service can give for each must
// read as a failure, never as "there is nothing here". The other readers are in src/features/badAnswers.test.ts.
import { expect, test, type Page } from "@playwright/test";
import { strToU8, zipSync } from "fflate";
import { editLayer, expandLegend, openApp, prepare } from "./helpers";
import { makePng } from "./png";

const CORS = { "access-control-allow-origin": "*" };
const JSON_ERROR = JSON.stringify({
  error: { code: 400, message: "Failed to execute query.", details: [] },
});
const NOT_DATA: Record<string, string> = {
  "a JSON error": JSON_ERROR,
  "an HTML page":
    "<!DOCTYPE html><html><head><title>Sign in</title></head><body>Please sign in</body></html>",
  "an XML error report": `<?xml version="1.0"?><ServiceExceptionReport><ServiceException>No such layer</ServiceException></ServiceExceptionReport>`,
  "plain text": "Service Unavailable",
  "an empty body": "",
};
const half = (whole: Buffer) => whole.subarray(0, Math.floor(whole.length / 2));

const answer = (page: Page, address: string | RegExp, body: string | Buffer, contentType = "text/plain") =>
  page.route(address, (r) => r.fulfill({ status: 200, contentType, headers: CORS, body }));

async function clickMapCentre(page: Page) {
  const box = (await page.locator("#map").boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
}
const popupOf = (page: Page) => page.getByRole("dialog", { name: /Details at/ });
const statusOf = (page: Page) => page.locator("mp-status");

test.describe("a KML layer", () => {
  const CITIES = /SampleWorldCities\S+\/query/;
  const city = (name: string, inside = "") =>
    `<Placemark><name>${name}</name>${inside}<Point><coordinates>-64.78,32.29</coordinates></Point></Placemark>`;
  const kml = (inside: string) =>
    `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document>${inside}</Document></kml>\n`;
  const ask = async (page: Page, body: string | Buffer) => {
    await prepare(page);
    await answer(page, CITIES, body);
    // The time zones answer at once, so the box is open whatever the cities say.
    await openApp(page, "?v=-64.78,32.29,5&l=time-zones&l=cities");
    await clickMapCentre(page);
    await expect(popupOf(page)).toBeVisible();
    await expect(popupOf(page)).not.toContainText("Checking");
  };

  const whole = Buffer.from(kml(city("Hamilton") + city("St. George's")));
  // A prefix that is used and never declared is an error as well, and can be the only one the browser reports.
  const ORDER = "<gx:drawOrder>1</gx:drawOrder>";
  const prefixed = kml(city("Hamilton", ORDER) + city("St. George's"));
  const lines = prefixed.replaceAll("><", ">\n<");
  const upTo = (file: string, end: string) => file.slice(0, file.lastIndexOf(end));
  const bad: Record<string, string | Buffer> = {
    ...NOT_DATA,
    "a place without coordinates": kml(city("Hamilton").replace("-64.78,32.29", "")),
    "a file cut off half way": half(whole),
    "a file cut off after its first place": whole.subarray(0, whole.indexOf("<name>St.")),
    "a packed file cut off half way": half(Buffer.from(zipSync({ "doc.kml": strToU8(whole.toString()) }))),
    "a file with an undeclared prefix, cut off after its first place": upTo(prefixed, "<Placemark>"),
    "a file with an undeclared prefix, cut off in its second place": upTo(prefixed, "<Point>"),
    "a file with an undeclared prefix, cut off before its end": upTo(prefixed, "</Document>"),
    "a file of several lines with an undeclared prefix, cut off": upTo(lines, "<Point>"),
    "a file with an undeclared prefix and a wrong end tag": prefixed.replace("</Point>", "</Pont>"),
  };
  for (const [what, body] of Object.entries(bad))
    test(`${what} is a failure`, async ({ page }) => {
      await ask(page, body);
      const popup = popupOf(page);
      await expect(popup).toContainText(/Cities: the service did not answer/);
      await expect(popup).not.toContainText("Nothing here");
      await expect(statusOf(page)).toContainText(/Cities: could not load/);
      if (body !== JSON_ERROR) return;
      await expect(popup).toContainText("Failed to execute query.");
      await expect(statusOf(page)).toContainText("Failed to execute query.");
    });

  test("a file without places has nothing here, and no failure", async ({ page }) => {
    await ask(page, kml(""));
    await expect(popupOf(page)).toContainText(/Nothing here: .*Cities/);
    await expect(statusOf(page)).not.toContainText("Cities");
  });

  const UNREAD: Record<string, string> = {
    "only links to other files, which are not read":
      "<NetworkLink><Link><href>https://example.test/more.kml</href></Link></NetworkLink>",
    "only has pictures, which are not shown":
      "<GroundOverlay><Icon><href>https://example.test/x.png</href></Icon></GroundOverlay>",
  };
  for (const [what, inside] of Object.entries(UNREAD))
    test(`a file that ${what}: says so until it is dismissed`, async ({ page }) => {
      await page.clock.install();
      await ask(page, kml(inside));
      await expect(popupOf(page)).not.toContainText("Cities");
      const message = statusOf(page).locator(".msg", { hasText: `Cities: the file ${what}` });
      await page.clock.runFor(3500); // longer than a message that only passes by
      await expect(message).toBeVisible();
      await message.getByRole("button", { name: "Dismiss" }).click();
      await expect(message).toHaveCount(0);
    });

  test("a file that is read in part says so, and does not answer that nothing is here", async ({ page }) => {
    const elsewhere = city("Hamilton").replace("-64.78,32.29", "10,10");
    await ask(
      page,
      kml(elsewhere + "<NetworkLink><Link><href>https://example.test/more.kml</href></Link></NetworkLink>"),
    );
    await expect(popupOf(page)).not.toContainText("Cities");
    await expect(statusOf(page)).toContainText("Cities: the file links to other files, which are not read");
  });

  const OLD = `<!-- ${city("Old")} -->`;
  const good: Record<string, string> = {
    "a prefix that it never declares": kml(city("Hamilton", ORDER) + city("Hamilton")),
    "such a prefix and a place in a comment": kml(OLD + city("Hamilton", ORDER)).replace(
      "<kml",
      `${OLD}<kml`,
    ),
    "such a prefix and a tag in a description": kml(
      city("Hamilton", `<description><![CDATA[one <Placemark> per site]]></description>${ORDER}`),
    ),
    "such a prefix on an attribute": kml(city("Hamilton").replace("<Point>", `<Point gx:id="1">`)),
    "such a prefix on its first tag": kml(city("Hamilton")).replace(
      "<kml ",
      `<kml xsi:schemaLocation="a b" `,
    ),
    "such a prefix and one that it does declare": kml(
      city("Hamilton", `${ORDER}<atom:author><atom:name>A</atom:name></atom:author>`),
    ).replace("<kml ", `<kml id="a>b" xmlns:atom = 'http://www.w3.org/2005/Atom' xml:lang="en" `),
    // Only the track has a place, and only with its own meaning of the prefix.
    "a prefix that only one inner tag declares": kml(
      `<Placemark><name>Hamilton</name>${ORDER}<gx:Track xmlns:gx="http://www.google.com/kml/ext/2.2">` +
        `<when>2026-12-10T00:00:00Z</when><when>2026-12-10T01:00:00Z</when>` +
        `<gx:coord>-66 32.29 0</gx:coord><gx:coord>-63 32.29 0</gx:coord></gx:Track></Placemark>`,
    ),
    "such a prefix on a name that is not the placemark's": kml(
      city("Hamilton", "<o:name>Something else</o:name><o:Point>1</o:Point>"),
    ),
    "such a prefix on a track": kml(
      `<Placemark><name>Hamilton</name><gx:Track>` +
        `<when>2026-12-10T00:00:00Z</when><when>2026-12-10T01:00:00Z</when>` +
        `<gx:coord>-66 32.29 0</gx:coord><gx:coord>-63 32.29 0</gx:coord></gx:Track></Placemark>`,
    ),
    "such a prefix on every tag": kml(city("Hamilton"))
      .replace(/(<\/?)(\w)/g, "$1k:$2")
      .replace(/ xmlns="[^"]*"/, ""),
    "an empty line before its start": `\n${kml(city("Hamilton"))}`,
    "such a prefix and others that are only text": kml(
      city(
        "Hamilton",
        `<description><![CDATA[<o:p>a</o:p> b:c="1"]]> d:e="2" 12:30=noon</description>${ORDER}`,
      ),
    ),
    "a document as its first tag": `<Document>${city("Hamilton", ORDER)}</Document>`,
  };
  for (const [what, body] of Object.entries(good))
    test(`a file with ${what} is still read`, async ({ page }) => {
      await ask(page, body);
      await expect(popupOf(page)).toContainText("Hamilton");
      await expect(statusOf(page)).not.toContainText("Cities");
    });
});

test.describe("a value at a point", () => {
  const TILES = /gibs\.\S+\/GHRSST_\S+\.png/;
  const COLOURS = /gibs\.\S+\/colormaps\//;
  const tile = makePng(256, (x, y) => [x, y, (x * y) % 256, 255]);
  const ask = async (page: Page, address: RegExp, body: string | Buffer, type: string) => {
    await prepare(page);
    await answer(page, address, body, type);
    await openApp(page, "?v=-68,38,5&d=2026-12-10&l=sst-mur");
    await clickMapCentre(page);
    const popup = popupOf(page);
    await expect(popup).toBeVisible();
    await expect(popup).not.toContainText("Checking");
    return popup;
  };
  const pictures: Record<string, string | Buffer> = {
    ...NOT_DATA,
    "a picture cut off half way": half(tile),
    "a picture cut off near its end": tile.subarray(0, tile.length - 20),
    "a picture of another size": makePng(8, () => [0, 0, 0, 0]),
    "a picture in other colours": makePng(256, () => [1, 250, 1, 255]),
  };
  for (const [what, body] of Object.entries(pictures))
    test(`${what} is a failure`, async ({ page }) => {
      const popup = await ask(page, TILES, body, "image/png");
      await expect(popup).toContainText(/did not answer/);
      await expect(popup).not.toContainText(/no data|nothing/i);
    });
  test("a colour map cut off half way is a failure", async ({ page }) => {
    const entries = Array.from(
      { length: 9 },
      (_, i) => `<ColorMapEntry rgb="${i},0,9" value="[${i},${i + 1})"/>`,
    );
    const popup = await ask(page, COLOURS, `<ColorMaps><ColorMap><Entries>${entries.join("")}`, "text/xml");
    await expect(popup).toContainText(/did not answer/);
    await expect(popup).not.toContainText(/no data|nothing/i);
  });
  test("a transparent picture is no data here", async ({ page }) => {
    const popup = await ask(
      page,
      TILES,
      makePng(256, () => [0, 0, 0, 0]),
      "image/png",
    );
    await expect(popup).not.toContainText(/did not answer/);
    await expect(popup).toContainText(/no data|nothing/i);
  });
});

test.describe("a legend picture", () => {
  // Of a picture that was cut off, the browser shows the part that came.
  for (const [what, body] of Object.entries(NOT_DATA))
    test(`${what} is a failure`, async ({ page }) => {
      await prepare(page);
      await editLayer(page, "imagery", "truecolor", (layer) => {
        layer.legend = { url: "https://legend.test/scale.png" };
      });
      await answer(page, "https://legend.test/scale.png", body, "image/png");
      await openApp(page, "?l=truecolor");
      await expandLegend(page);
      await expect(page.locator("mp-legend")).toContainText("The colour scale could not be loaded.");
    });

  test("opening the layer again asks for the picture again", async ({ page }) => {
    const SCALE = "https://legend.test/scale.png";
    await prepare(page);
    await editLayer(page, "imagery", "truecolor", (layer) => {
      layer.legend = { url: SCALE };
    });
    await answer(page, SCALE, "", "image/png");
    await openApp(page, "?l=truecolor");
    const legend = await expandLegend(page);
    const failure = legend.getByText("The colour scale could not be loaded.");
    await expect(failure).toBeVisible();
    await answer(
      page,
      SCALE,
      makePng(8, () => [1, 2, 3, 255]),
      "image/png",
    );
    const row = legend.locator("button.name");
    await row.click();
    await expect(row).toHaveAttribute("aria-expanded", "false");
    await row.click();
    await expect(legend.getByRole("img", { name: /Colour scale for/ })).toBeVisible();
    await expect(failure).toHaveCount(0);
  });
});

// Some services send only a part of what is there, which is not "all there is". It is said while that part is drawn.
test("a part is said to be one only while its layer is drawn", async ({ page }) => {
  await prepare(page);
  await editLayer(page, "reference", "earthquakes", (layer) => {
    layer.minZoom = 4;
  });
  let asked = 0;
  await page.route(/USGS_Seismic_Data_v1/, (r) => {
    asked++;
    return r.fulfill({
      headers: CORS,
      json: {
        objectIdFieldName: "OBJECTID",
        geometryType: "esriGeometryPoint",
        spatialReference: { wkid: 3857 },
        exceededTransferLimit: true,
        features: [{ attributes: { OBJECTID: 1 }, geometry: { x: 0, y: 0 } }],
      },
    });
  });
  await openApp(page, "?v=0,0,5&l=earthquakes");
  const part = statusOf(page).getByText("showing the first 1 features here");
  await expect(part).toBeVisible();
  const zoomTo = (zoom: number) =>
    page.evaluate((zoom) => {
      type State = { view: object };
      const mp = (window as unknown as { __mp: { store: { update(f: (s: State) => State): void } } }).__mp;
      mp.store.update((s) => ({ ...s, view: { ...s.view, zoom } }));
    }, zoom);
  await zoomTo(2);
  await expect(part).toHaveCount(0);
  const before = asked;
  await zoomTo(5);
  await expect(part).toBeVisible();
  expect(asked, "back where it was, nothing is asked again").toBe(before);
});
