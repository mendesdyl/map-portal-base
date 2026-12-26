// A portal in a page under test. The portal is found by its own element, so the site needs no hook for its tests.
import type { Page } from "@playwright/test";
import type { AppContext } from "../src/index";

type WithContext = Element & { ctx?: AppContext };

/** Opens `address` and waits until the portal is there and has drawn its map once. */
export async function openPortal(page: Page, address = "/"): Promise<void> {
  await page.goto(address);
  await page.waitForFunction(() => Boolean(document.querySelector<WithContext>("mp-app")?.ctx));
  await waitForRender(page);
}

/** Resolves when the map has finished drawing: every tile in view has loaded or failed. */
export async function waitForRender(page: Page, timeout = 20_000): Promise<void> {
  await page.evaluate(
    (ms) =>
      new Promise<void>((resolve, reject) => {
        const map = document.querySelector<WithContext>("mp-app")?.ctx?.map.map;
        if (!map) return reject(new Error("there is no portal on the page"));
        const timer = setTimeout(() => reject(new Error("map did not finish rendering")), ms);
        map.once("rendercomplete", () => {
          clearTimeout(timer);
          resolve();
        });
        map.render();
      }),
    timeout,
  );
}

/** The state of the portal: its window of time, layers, view and basemap. */
export function portalState(page: Page): Promise<ReturnType<AppContext["store"]["get"]>> {
  return page.evaluate(() => {
    const ctx = document.querySelector<WithContext>("mp-app")?.ctx;
    if (!ctx) throw new Error("there is no portal on the page");
    return ctx.store.get();
  });
}
