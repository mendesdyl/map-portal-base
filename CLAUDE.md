# Map Portal Base

A static, provider-neutral map portal (Vite, TypeScript, OpenLayers, Lit) that other sites are built from. Derived from the CoastWatch Data Portal project; Apache-2.0. Read [ARCHITECTURE.md](ARCHITECTURE.md) before changing behaviour.

## Non-negotiable rules

1. **No hard-coded layers in `src/`.** Every layer, legend, palette, default, module and tree entry comes from `public/config/**/*.json`, validated by `schemas/*.schema.json`. Code is driven by a layer's `source.type`, never by its id.
2. **Never set `crossOrigin` on an image source whose host isn't marked CORS-enabled** (`public/config/app.json` → `hosts`). Doing so breaks the layer.
3. **No provider in the code.** `src/` names no data provider, in code, comments, messages or tests; wording comes from config (`app.json` title, contact, about; `services.json` names). Data identifiers belong in `public/config` and in fixtures. `scripts/boundary.test.mjs` checks this.
4. **No backend.** What a browser cannot read (no CORS header) comes from files under `public/snapshots/`, and every feature that uses one still works, in degraded form, when it is missing.
5. **The URL is the state.** View, layers, styles and dates go through `src/url/`. Its layer codec is generic: a new layer in config is addressable by URL with no code change.
6. **A portal keeps everything to itself.** Extend it only through `PortalApi` (`src/ui/registry.ts`), and keep what must be remembered in the context (`src/ui/context.ts`): no module-level state, no window events, no lookups in `document`. Two portals can share a page.
7. **Portals install this as a package.** What `src/index.ts`, `testing/`, `build/vite.ts`, the config format, the links and the CSS variables promise is public ([ARCHITECTURE.md](ARCHITECTURE.md#the-package)). A commit that breaks any of it has a `!` and a footer `BREAKING CHANGE: <what a portal has to do>`.
8. Accessibility is a feature: keyboard operable, visible focus, labels on every control, WCAG 2.1 AA contrast.

## Layout

```
src/
  core/     store, config loading, shared types (no DOM, no OL)
  time/     pure: windows of time (UTC), their tokens in URLs
  url/      pure URL-state codec (state ⇄ query string)
  map/      OpenLayers: map setup, one factory per source.type, layer sync
  ui/       Lit web components (shell, drawer, date bar, legend, panels)
  services/ snapshots, coverage, service requests, URL sync, downloads, user data
  features/ the built-in source types, panels and layer buttons, as features
  index.ts  the public entry (startPortal, features, types)
testing/         what a portal's tests may import (public)
build/           the Vite plugin for portals (public: vite.ts) and its parts
demo/            the demo: main.ts, with a feature of its own
public/config/   JSON config (see its CLAUDE.md)
schemas/         JSON Schemas for config
scripts/         config validation, boundary tests, the package, the steps of a release
templates/       the starter: a portal of its own that installs the base as a package
e2e/             Playwright tests (no network: fixtures answer the map services)
```

Dependencies point one way: `features → ui → map → services → core/time/url`. `core`, `time` and `url` must never import from `ol`, `lit` or the DOM, so they stay unit-testable in Node (`scripts/boundary.test.mjs`).

A data service that needs a key is configured in `services.json`; users supply their own. See "Services that need a key" in `public/config/CLAUDE.md`. Keys never go in the repository, config, URL state or messages.

Each folder with non-obvious rules has its own `CLAUDE.md`. Read it before editing there.

## Commands

```
pnpm dev            # local dev server
pnpm build          # validate config, type-check, build to dist/
pnpm typecheck
pnpm lint
pnpm test           # Vitest unit tests
pnpm check          # format, typecheck, lint, unit tests
pnpm test:e2e       # Playwright (builds and serves dist/)
pnpm validate:config
pnpm package        # the package for portals, to release/
pnpm release:dry    # every step of a release but publishing
```

## Workflow

- `main` is protected: no direct commits. Branch per change (`feat/legend-units`, `fix/date-clamp`), open a pull request into `main`, and merge after review once CI passes (its last job, `check`, is green only when every other job succeeded).
- Small commits, one logical change each, Conventional Commit style (`feat(time): …`, `test(url): …`, `chore: …`). History should read as the story of the project.
- Unit tests live next to the code (`foo.ts` + `foo.test.ts`). Every feature gets a unit test and, if it is visible, an e2e assertion.
- Tests that ask a real service are opt-in (`LIVE=1`), so CI stays deterministic.
- Never weaken or skip a test to get it to pass.
- Releases: bump `version` in `package.json` (and in the starter's address) in a PR, run `pnpm release:dry`, merge, then push the tag `vX.Y.Z`: `.github/workflows/release.yml` checks everything and makes the GitHub release. Its title is the tag and nothing else; the notes come from the commits. Never move or delete a tag.
- Deploys (`.github/workflows/deploy.yml`) start by hand only. The site root is built from the latest release, `/next/` from `main` (not indexed, labelled as a preview in Help). Build metadata (`__APP_VERSION__`, `__APP_COMMIT__`, `__APP_CHANNEL__`), the page's title and description, and the Google Tag Manager snippet (`app.json` → `analytics.gtmId`, `null` here, release channel only) are put in by `vite.config.ts` via `build/`.
