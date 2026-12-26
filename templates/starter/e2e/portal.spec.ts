import { expect, test, type Page } from "@playwright/test";
import {
  CORS,
  makePng,
  mockNetwork,
  openPortal,
  portalState,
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

test("says so when the stations do not come", async ({ page }) => {
  await mockNetwork(page, [[/^gibs\.earthdata\.nasa\.gov\/.*\.jpeg$/, tile]]);
  await page.route("**/data/air-temperature.json", (route) => route.fulfill({ status: 503 }));
  await openPortal(page);
  const popup = await askTheMiddle(page);
  await expect(popup).toContainText("the service did not answer (HTTP 503)");
});
