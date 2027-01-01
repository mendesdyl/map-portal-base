# e2e: Playwright

- Runs against the production build (`pnpm build && vite preview` on :4173) in four projects:
  `desktop`, `phone` (Pixel 7), and for `visual/` `look` and `pictures` (`shots.spec.ts`). CI runs them in jobs side by side. A server is never reused, so a stale build can't hide changes.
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

## visual/: how a portal looks

- `scenes.ts` opens the demo (`pages/look.html`, with map tools) with fixed data, clock and one of three backdrops (black, white, busy), and
  `VIEWS` brings every surface on screen. A new surface gets a view, and with it every test here.
- `contrast.spec.ts` compares a picture with one without text and icons, and works out WCAG contrast from the pixels. `focus.spec.ts` does so for
  focus rings, and runs axe on every view in every mode. `layout.spec.ts` checks by geometry that nothing covers a control, from 320 to 1920 px.
- `shots.spec.ts` compares a picture of each surface in each version with the one in `shots/`. They are made and compared on Linux, in CI, with one font;
  on a Mac the test is skipped. When CI fails because a look changed on purpose, it leaves new pictures behind: `pnpm shots` puts those of the
  branch's last run in `shots/`. Look at every one before you commit it (the pull request shows old and new side by side): a fault in it would be protected from then on.
- These run in the projects `look` and `pictures` only: they set the size themselves. They are not retried in CI, and what a failure leaves
  behind is small (`REPORT` in `scenes.ts`): the steps, the page at each step and a last picture, or for `shots.spec.ts` the expected and the actual
  picture and their difference.
