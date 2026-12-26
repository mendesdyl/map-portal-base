// The world outside the site, for browser tests: what the test names is answered, all the rest is refused, so a test
// never reaches a real service and a request that nobody thought of shows up.
import type { Page, Route } from "@playwright/test";

/** Fulfils the route. `url` is the address asked for. */
export type NetworkAnswer = (route: Route, url: URL) => Promise<void>;

export interface MockedNetwork {
  /** Every address outside the site that was asked for, in order (a live list). */
  asked: string[];
  /** Those of them that had no answer and were refused. */
  refused: string[];
}

const OUTSIDE = /^https?:\/\/(?!(?:localhost|127\.0\.0\.1)[:/])/;

/** What a map service sends with an answer that browsers may read from any site. */
export const CORS = { "access-control-allow-origin": "*" };

/**
 * Answers requests that leave this machine. Each pattern is held against host and path ("tiles.example.org/3/2/1.png"),
 * and the first that matches answers. It works on the browser context, so a `page.route` of a test wins over it.
 */
export async function mockNetwork(
  page: Page,
  answers: readonly (readonly [RegExp, NetworkAnswer])[],
): Promise<MockedNetwork> {
  const network: MockedNetwork = { asked: [], refused: [] };
  page.on("request", (r) => {
    if (OUTSIDE.test(r.url())) network.asked.push(r.url());
  });
  await page.context().route(OUTSIDE, (route) => {
    const url = new URL(route.request().url());
    const answer = answers.find(([pattern]) => pattern.test(url.host + url.pathname));
    if (answer) return answer[1](route, url);
    network.refused.push(url.href);
    return route.abort();
  });
  return network;
}
