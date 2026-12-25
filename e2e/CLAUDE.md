# e2e: Playwright

- Runs against the production build (`pnpm build && vite preview` on :4173) in two projects:
  `desktop` and `phone` (Pixel 7). A server is never reused, so a stale build can't hide changes.
- `window.__mp` exposes the app context for assertions; read state with `state(page)`. Drive the UI
  through roles and labels, as a user would.
- "The map works" means pixels: `waitForRender()` waits for OL `rendercomplete`, and `paintedFraction()`
  samples the canvas. Canvas pixels can only be read when every visible layer is CORS-enabled; for
  non-CORS layers, assert on tile load events instead.
- Every visible feature gets an e2e test, plus an axe scan of new panels (no serious or critical
  WCAG 2.1 AA violations).
- No test needs a network. `network.ts` answers the map services from fixtures and refuses every other
  address; `openApp()` turns it on (call `prepare(page)` first when a test adds its own routes: a page route
  wins over the fixtures). Value tiles run through 200 classes from left to right, so a pixel's value can be
  worked out from its longitude.
- `openApp()` also adds the test layers in `fixtures/layers.ts` to the demo config (`level`, `hourly`, `tracks`,
  `coastlines`). A test that needs a layer to look different changes the config on its way to the app with
  `editLayer()` / `editConfig()`; the files under `public/config` stay as they are.
- `playwright.config.ts` seeds localStorage `mp.tour.v1` so the first-visit tour prompt never shows; a test that wants it uses `test.use({ storageState: { cookies: [], origins: [] } })`. Notices are tested by routing `**/config/notices.json` to a fixture with dates relative to today.
- `pages/two-portals.html` starts two portals on one page (`window.__portals`), the second with a source type, tool and panel of its own from
  `src/fixtures/pinsFeature.ts`. It is built only when `E2E_PAGES` is set, as `playwright.config.ts` does, so it is never published.
