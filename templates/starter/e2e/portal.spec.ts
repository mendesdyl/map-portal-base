import { expect, test, type Page, type Route } from "@playwright/test";
import {
  CORS,
  makePng,
  mockNetwork,
  openPortal,
  portalState,
  waitForRender,
  type NetworkAnswer,
} from "map-portal-base/testing";

const ocean = makePng(256, () => [20, 40, 80, 255]);
const tile: NetworkAnswer = (route) =>
  route.fulfill({ contentType: "image/png", headers: CORS, body: ocean });

/** Enter on the map asks about its middle, where a station is. */
async function askTheMiddle(page: Page) {
  await page.getByRole("region", { name: "Map. Use arrow keys" }).press("Enter");
  return page.getByRole("dialog", { name: /^Details at/ });
}

test("shows the stations, and a click reads one", async ({ page }) => {
  const network = await mockNetwork(page, [[/^gibs\.earthdata\.nasa\.gov\/.*\.jpeg$/, tile]]);
  await openPortal(page);
  await expect(page).toHaveTitle("My portal");
  expect((await portalState(page)).layers.map(({ id }) => id)).toEqual(["air-temperature"]);

  const popup = await askTheMiddle(page);
  await expect(popup).toContainText("Air temperature (°C)");
  await expect(popup).toContainText("21.4");
  expect(network.refused).toEqual([]);
});

/** Opens the portal with another answer for the file of the stations. */
async function openWith(page: Page, answer: (route: Route) => unknown) {
  await mockNetwork(page, [[/^gibs\.earthdata\.nasa\.gov\/.*\.jpeg$/, tile]]);
  await page.route("**/data/air-temperature.json", async (route) => void (await answer(route)));
  await openPortal(page);
}
const stations = (list: unknown[]) => (route: Route) => route.fulfill({ json: { stations: list } });
const messages = (page: Page) => page.getByRole("status").filter({ hasText: "Air temperature (°C)" });

const good = { at: [-20, 30], value: 21.4 };
for (const [name, answer, why] of [
  ["a server error", (route) => route.fulfill({ status: 503 }), /HTTP 503/],
  ["another form", (route) => route.fulfill({ json: { error: "down" } }), /no list of stations/],
  ["one entry that cannot be read", stations([good, { value: 1 }]), /station 2 cannot be read/],
  ["no answer", () => {}, /timed out/],
] satisfies [string, (route: Route) => unknown, RegExp][])
  test(`says that the stations did not come: ${name}`, async ({ page }) => {
    // The 15 seconds that a server gets are a fifth of a second here.
    await page.addInitScript(() => {
      const { timeout } = AbortSignal;
      AbortSignal.timeout = (ms) => timeout.call(AbortSignal, ms / 75);
    });
    await openWith(page, answer);
    await expect(messages(page)).toContainText("the service did not answer");
    await expect(messages(page)).toContainText(why);
    const popup = await askTheMiddle(page);
    await expect(popup).toContainText("the service did not answer");
    await expect(popup).toContainText(why);
  });

test("an empty list is no failure: nothing is there", async ({ page }) => {
  await openWith(page, stations([]));
  const popup = await askTheMiddle(page);
  await expect(popup).toContainText("No data at this point");
  await expect(messages(page)).toHaveCount(0);
});

test("a layer that is removed while it loads leaves no message behind", async ({ page }) => {
  let fail = async () => {};
  await openWith(page, (route) => (fail = () => route.fulfill({ status: 503 })));
  await expect(messages(page)).toContainText("Loading");
  await page.getByRole("button", { name: "Layers", exact: true }).click();
  await page.getByRole("button", { name: "Show Air temperature (°C) on map" }).click();
  await expect(messages(page)).toHaveCount(0);
  const answered = page.waitForResponse("**/data/air-temperature.json");
  await fail();
  await answered;
  await waitForRender(page);
  await expect(messages(page)).toHaveCount(0);
});

test("the site has the licence texts of what is in it", async ({ request }) => {
  const texts = await (await request.get("/licenses.md")).text();
  // Only packages are listed. With BASE_SRC, to try a change of the base, the base is none.
  const base = process.env.BASE_SRC ? [] : ["map-portal-base"];
  for (const name of [...base, "ol", "lit"])
    expect(texts).toMatch(new RegExp(`^## ${name} - `, "m"));
});
