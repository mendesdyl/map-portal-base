// Clicking the map: the value of every layer whose pixels we read, and when the popup stays away.
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { failTiles, openApp } from "./helpers";

const QUERY = "?v=-68,38,5&d=2026-12-10&l=sst-mur";
const popupOf = (page: Page) => page.getByRole("dialog", { name: /Details at/ });

async function clickMapCentre(page: Page) {
  const box = (await page.locator("#map").boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
}

async function axe(page: Page) {
  const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  return r.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
}

test.describe("point value on click", () => {
  test("latitude, longitude and one value per layer that has any", async ({ page }) => {
    await openApp(page, `${QUERY}&l=level&l=truecolor`);
    await clickMapCentre(page);
    const popup = popupOf(page);
    await expect(popup).toBeVisible();
    await expect(popup).toContainText("38°N, 68°W");
    // The two layers with values are listed, not the picture.
    const rows = popup.locator("li");
    await expect(rows).toHaveCount(2);
    await expect(popup).not.toContainText("True color");
    // 68 degrees west is 82% into a tile of zoom level 7, the finest: class 164 of 200.
    await expect(rows.filter({ hasText: "Sea level anomaly" }).locator(".value")).toHaveText("about 0.645");
    await expect(rows.filter({ hasText: "Sea level anomaly" }).locator(".unit")).toHaveText(/^m/);
    await expect(rows.filter({ hasText: "SST 1 km" }).locator(".unit")).toHaveText(/^K/);
    await expect(rows.filter({ hasText: "SST 1 km" })).toContainText("2026-12-10");
    await expect(rows.filter({ hasText: "SST 1 km" })).toContainText("From NASA GIBS");
    expect(await axe(page)).toEqual([]);
  });

  test("a study copy answers for its own date", async ({ page }) => {
    await openApp(page, `${QUERY}:d=2026-11-01`);
    await clickMapCentre(page);
    await expect(popupOf(page).locator(".name")).toContainText("2026-11-01");
  });

  test("Esc closes it and focus returns to the map; Enter on the map asks about the centre", async ({
    page,
  }) => {
    await openApp(page, QUERY);
    await page.locator("#map").focus();
    await page.keyboard.press("Enter");
    const popup = popupOf(page);
    await expect(popup).toBeVisible();
    await expect(popup).toContainText("38°N, 68°W");
    await expect(popup).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(popup).toHaveCount(0);
    await expect(page.locator("#map")).toBeFocused();
  });

  test("no popup when no layer with values is visible", async ({ page }) => {
    await openApp(page, "?v=-68,38,5&d=2026-12-10&l=truecolor");
    await clickMapCentre(page);
    await page.waitForTimeout(600);
    await expect(popupOf(page)).toHaveCount(0);
  });

  test("a layer whose tiles are missing says there is no value", async ({ page }) => {
    await failTiles(page, "/Test_Sea_Level/");
    await openApp(page, "?v=-68,38,5&d=2026-12-10&l=level");
    await clickMapCentre(page);
    await expect(popupOf(page).locator(".value")).toHaveCount(0);
    await expect(popupOf(page).locator(".val")).toContainText(/No (data|value)|Could not read/);
  });
});
