// Services that need the user's own key. No real one does, so the config is faked: a service with a `key`
// and two layers, one on a host that may receive it and one on a host that may not.
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { openApp } from "./helpers";
import { makePng } from "./png";

const KEY = "made-up-test-key-4321";
const tile = makePng(256, (x) => [200, x % 256, 40, 255]);
const config = (file: string) =>
  JSON.parse(readFileSync(new URL(`../public/config/${file}`, import.meta.url), "utf8"));

const layer = (id: string, host: string) => ({
  id,
  title: id,
  group: "imagery",
  kind: "imagery",
  status: "active",
  service: "test-service",
  attribution: "Test",
  source: {
    type: "xyz-time",
    url: `https://${host}/{z}/{y}_{x}.png?d={YYYYMMDD}`,
    projection: "EPSG:3857",
    tileSize: 256,
    minZoom: 0,
    maxZoom: 5,
    time: { code: "d", step: "P1D" },
  },
});

/** Returns the URLs requested from each fake host (live arrays). */
async function fakeKeyedService(page: Page) {
  const services = config("services.json");
  services.services.push({
    id: "test-service",
    name: "Test Tile Service",
    url: "https://keyed.example.test/",
    key: {
      label: "access key",
      help: "A made-up service for tests.",
      helpUrl: "https://keyed.example.test/signup",
      in: "query",
      name: "access_key",
      hosts: ["keyed.example.test"],
      pattern: "^[a-z0-9-]{8,}$",
    },
  });
  const imagery = config("layers/imagery.json");
  imagery.layers.push(layer("test-keyed", "keyed.example.test"), layer("test-other", "other.example.test"));
  await page.route("**/config/services.json", (r) => r.fulfill({ json: services }));
  await page.route("**/config/layers/imagery.json", (r) => r.fulfill({ json: imagery }));
  const seen = { keyed: [] as string[], other: [] as string[] };
  for (const name of ["keyed", "other"] as const)
    await page.route(`https://${name}.example.test/**`, (r) => {
      seen[name].push(r.request().url());
      return r.fulfill({ status: 200, contentType: "image/png", body: tile });
    });
  return seen;
}

const dialog = (page: Page) => page.getByRole("dialog", { name: "Test Tile Service: your key" });
const addKeyButtons = (page: Page) => page.locator("mp-status").getByRole("button", { name: "Add key" });

test("asks once, keeps the key, sends it only to the allowed host, and forgets it on Remove", async ({
  page,
}) => {
  const logs: string[] = [];
  page.on("console", (m) => logs.push(m.text()));
  const seen = await fakeKeyedService(page);
  await openApp(page, "?l=test-keyed&l=test-other");

  // Without a key: a prompt, and not one tile request.
  await expect(page.locator("mp-status")).toContainText("Test Tile Service needs your own key");
  expect(seen.keyed).toEqual([]);
  expect(seen.other).toEqual([]);

  await expect(addKeyButtons(page)).toHaveCount(1); // two layers, one service, one prompt
  await addKeyButtons(page).click();
  const input = dialog(page).getByLabel("access key", { exact: true });
  await expect(input).toBeFocused();
  await expect(input).toHaveAttribute("type", "password");
  await expect(dialog(page)).toContainText(
    "Saved only in this browser on this device. It is sent only to keyed.example.test.",
  );
  const scan = await new AxeBuilder({ page }).include("mp-key-dialog").analyze();
  expect(scan.violations.filter((v) => v.impact === "serious" || v.impact === "critical")).toEqual([]);
  await page.screenshot({ path: test.info().outputPath("dialog.png") });
  await input.press("Enter");
  await expect(dialog(page)).toContainText("Paste your key first.");
  await input.fill("NO");
  await dialog(page).getByRole("button", { name: "Save" }).click();
  await expect(dialog(page)).toContainText("does not look like a valid access key");
  await expect(input).toHaveAttribute("aria-invalid", "true");
  await dialog(page).getByRole("button", { name: "Show key" }).click();
  await expect(input).toHaveAttribute("type", "text");
  await input.fill(`  ${KEY}  `);
  await input.press("Enter");
  await expect(dialog(page)).toHaveCount(0);
  await expect(addKeyButtons(page)).toHaveCount(0);

  await expect.poll(() => seen.keyed.length).toBeGreaterThan(0);
  await expect.poll(() => seen.other.length).toBeGreaterThan(0);
  expect(seen.keyed.every((u) => u.endsWith(`&access_key=${KEY}`))).toBe(true);
  expect(seen.other.some((u) => u.includes(KEY) || u.includes("access_key"))).toBe(false);
  expect(page.url()).toContain("l=test-keyed");
  expect(page.url()).not.toContain(KEY);

  // Reload: no prompt, and tiles carry the key straight away.
  seen.keyed.length = 0;
  await page.reload();
  await expect.poll(() => seen.keyed.length).toBeGreaterThan(0);
  expect(seen.keyed.every((u) => u.includes(`access_key=${KEY}`))).toBe(true);
  await expect(addKeyButtons(page)).toHaveCount(0);
  expect(page.url()).not.toContain(KEY);

  // Help lists it masked; Remove clears it and the prompt comes back.
  await page.getByRole("button", { name: /^Help/ }).click();
  const help = page.locator("mp-help-extras");
  await expect(help).toContainText("Test Tile Service: key saved (••••4321)");
  await expect(help).not.toContainText(KEY);
  const change = help.getByRole("button", { name: "Change key for Test Tile Service" });
  await change.click();
  await expect(dialog(page).getByLabel("access key", { exact: true })).toHaveValue("");
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toHaveCount(0);
  await expect(change).toBeFocused();
  await change.click();
  seen.keyed.length = 0;
  await dialog(page).getByRole("button", { name: "Remove" }).click();
  await expect(help).toContainText("Test Tile Service: no key saved");
  await expect(addKeyButtons(page)).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("mp.serviceKeys.v1"))).toBeNull();
  expect(seen.keyed).toEqual([]);
  expect(logs.join("\n")).not.toContain(KEY);
});

test("shows no key interface with the real config", async ({ page }) => {
  await openApp(page);
  await page.getByRole("button", { name: /^Help/ }).click();
  await expect(page.locator("mp-help-panel")).toContainText("Keyboard");
  await expect(page.getByText("Service keys")).toHaveCount(0);
  await expect(page.getByText("needs your own key")).toHaveCount(0);
  await expect(page.locator("mp-key-dialog")).toHaveCount(0);
});
