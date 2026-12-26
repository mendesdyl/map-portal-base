import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { openApp } from "./helpers";

const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
const notice = (id: string, extra: object = {}) => ({
  id,
  severity: "info",
  title: `Title ${id}`,
  text: `Text of ${id}`,
  dismissible: true,
  ...extra,
});

async function withNotices(page: Page, notices: object[]) {
  await page.route("**/config/notices.json", (r) => r.fulfill({ json: { notices } }));
  await openApp(page);
}
const banner = (page: Page) => page.locator("mp-notices");

test.describe("notices", () => {
  test("none ship by default", async ({ page }) => {
    await openApp(page);
    // With nothing to show the banner is not even loaded.
    await expect(banner(page)).toHaveCount(0);
  });

  test("show only between their start and end dates", async ({ page }) => {
    await withNotices(page, [
      notice("now", { start: day(-1), end: day(1) }),
      notice("today-only", { start: day(0), end: day(0) }),
      notice("open"),
      notice("expired", { end: day(-1) }),
      notice("later", { start: day(1) }),
    ]);
    const b = banner(page);
    await expect(b.getByText("Title now")).toBeVisible();
    await expect(b.getByText("Title today-only")).toBeVisible();
    await expect(b.getByText("Title open")).toBeVisible();
    await expect(b.getByText("Title expired")).toHaveCount(0);
    await expect(b.getByText("Title later")).toHaveCount(0);
  });

  test("critical first, with links, and critical ones are alerts", async ({ page }) => {
    await withNotices(page, [
      notice("a"),
      notice("c", {
        severity: "critical",
        dismissible: false,
        links: [{ text: "Details", url: "https://example.org/status" }],
      }),
    ]);
    const items = banner(page).getByRole("listitem");
    await expect(items.first()).toContainText("Title c");
    await expect(banner(page).getByRole("alert")).toContainText("Critical notice: Title c");
    await expect(items.first().getByRole("link", { name: "Details" })).toHaveAttribute(
      "href",
      "https://example.org/status",
    );
    // Not dismissible: no button.
    await expect(items.first().getByRole("button")).toHaveCount(0);
  });

  test("dismissing hides it, and it stays hidden after a reload", async ({ page }) => {
    await withNotices(page, [notice("a"), notice("b")]);
    const b = banner(page);
    await b.getByRole("button", { name: "Dismiss notice: Title a" }).click();
    await expect(b.getByText("Title a")).toHaveCount(0);
    await expect(b.getByText("Title b")).toBeVisible();
    await page.reload();
    await page.waitForFunction(() => Boolean((window as unknown as { __mp?: unknown }).__mp));
    await expect(b.getByText("Title b")).toBeVisible();
    await expect(b.getByText("Title a")).toHaveCount(0);
    const stored = await page.evaluate(() => localStorage.getItem("mp.notices.dismissed.v1"));
    expect(JSON.parse(stored ?? "[]")).toEqual(["a"]);
  });

  test("critical notices are also listed in Help, even once dismissed", async ({ page }) => {
    await withNotices(page, [notice("c", { severity: "critical", title: "Service ending" }), notice("i")]);
    await banner(page).getByRole("button", { name: "Dismiss notice: Service ending" }).click();
    await expect(banner(page).getByText("Service ending")).toHaveCount(0);
    await page.getByRole("button", { name: "Help", exact: true }).click();
    const help = page.locator("mp-help-extras");
    await expect(help.getByText("Important notices")).toBeVisible();
    await expect(help.getByText("Service ending")).toBeVisible();
    await expect(help.getByText("Title i")).toHaveCount(0);
  });

  test("sit clear of the panel buttons and the readout, and are axe clean", async ({ page }) => {
    await withNotices(page, [
      notice("i"),
      notice("w", { severity: "warning" }),
      notice("c", { severity: "critical", links: [{ text: "More", url: "https://example.org" }] }),
    ]);
    const list = (await banner(page).getByRole("list", { name: "Notices" }).boundingBox())!;
    for (const sel of ['mp-app [data-panel="layers"]', 'mp-app [data-panel="help"]', "mp-readout .readout"]) {
      const b = (await page.locator(sel).first().boundingBox())!;
      const hit =
        list.x < b.x + b.width &&
        b.x < list.x + list.width &&
        list.y < b.y + b.height &&
        b.y < list.y + list.height;
      expect(hit, sel).toBe(false);
    }
    const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
    expect(
      r.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => v.id),
    ).toEqual([]);
  });

  test("come before the rail in tab order", async ({ page }) => {
    await withNotices(page, [notice("a")]);
    const order: string[] = [];
    for (let i = 0; i < 12 && !order.includes("rail"); i++) {
      await page.keyboard.press("Tab");
      const host = await page.evaluate(() => {
        const at = document.activeElement;
        return at?.shadowRoot?.activeElement?.closest(".rail") ? "rail" : (at?.localName ?? "");
      });
      if (order.at(-1) !== host) order.push(host);
    }
    expect(order.indexOf("mp-notices")).toBeGreaterThanOrEqual(0);
    expect(order.indexOf("mp-notices")).toBeLessThan(order.indexOf("rail"));
  });
});
