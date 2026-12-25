# Architecture

The base of a static map site: no server of our own, and no data provider in the code. The browser loads JSON config, builds one state object, and keeps the
URL, the map and the UI in step with it. About a ten minute read.

## Code layers

```
src/
  core/      store, actions, config loading, shared types   (no DOM, no OL, no Lit)
  time/      pure: date and time -> dated URL, UTC calendar (no DOM, no OL, no Lit)
  url/       pure codec: state <-> query string             (no DOM, no OL, no Lit)
  services/  snapshots, coverage, service requests, URL sync, legends, downloads, user data
  map/       OpenLayers: map, one factory per source.type, layer sync
  ui/        Lit web components: shell, drawer, date bar, legend, panels
  main.ts    bootstrap
```

Dependencies point one way. `core`, `time` and `url` must never import `ol`, `lit` or the DOM, so they unit-test in Node.
`scripts/boundary.test.mjs` fails when they do, and when a data provider's name appears in `src/`.

```mermaid
flowchart LR
  ui --> map
  ui --> services
  map --> services
  map --> time
  map --> url
  map --> core
  services --> core
  services --> url
  time --> core
  url --> core
```

`src/main.ts` is the only place that wires everything together.

## State and the URL

`src/core/store.ts` is a small typed pub/sub over an immutable `AppState` (types in `src/core/types.ts`,
defaults in `src/core/initialState.ts`). State changes are pure functions in `src/core/actions.ts`
(add or toggle a layer, set the date, update a style) applied with `store.update(...)`. Components never mutate state.

The URL is the serialization of the state. `src/url/codec.ts` encodes and decodes the query string
(`?v=lon,lat,zoom&d=date&bm=basemap&l=layer:field=value`). Per-layer fields (opacity, palette, range, pinned date)
are registered in `src/url/layerFields.ts`, so the codec is generic: a layer added in config is addressable with no
code change. Query strings of an older portal that used `layer*` keys are still decoded through `legacyId`. `src/services/urlSync.ts` handles history (push versus
replace, debounce, back button).

```mermaid
flowchart LR
  URL["URL query string"] <-->|src/url/codec.ts, services/urlSync.ts| S["AppState (core/store.ts)"]
  UI["ui/ Lit components"] -->|actions.ts via store.update| S
  S -->|subscribe, watches()| UI
  S -->|map/layerSync.ts| M["OpenLayers map"]
  M -->|moveend: setView| S
  CFG["public/config JSON"] --> S
  CFG --> M
```

## From config to the map

1. `src/core/config.ts` loads `public/config/app.json` and the files it names, then `layers/*.json`.
2. A layer entry has a `source` with a `type` (`gibs-wmts`, `xyz-time`, `arcgis-image`, `arcgis-mapserver`,
   `arcgis-featureserver`, `kml`, `snapshot-vector`, `snapshot-points`).
3. `src/map/registry.ts` maps each `source.type` to a factory (`registerLayerFactory`). The factories are in
   `src/map/sources/` and are imported for their side effect by `src/map/sources/index.ts`.
4. `src/map/layerSync.ts` watches `state.layers` and creates, updates, reorders and disposes OL layers. A factory only
   builds the layer and handles style and date updates; layerSync applies opacity, visibility and z-order for all.
5. `crossOrigin` is decided by `isCorsHost` in `src/core/config.ts`, which reads the host table in `app.json`.

Adding a layer is JSON. Adding a new family means a new factory file. Never branch on a layer id.

## Time

A layer's URL carries its own date tokens (`{YYYY}-{MM}-{DD}`, `{DOY}`, `{HH}{mm}`, ...); `src/time/template.ts` fills
them. A layer's `time.step` (`P1D`, `PT1H`, `PT10M`) says how often it has data. Everything is UTC calendar arithmetic.
The date bar steps at the finest step among the active layers, and sub-daily layers snap to their slots. See
[src/time/CLAUDE.md](src/time/CLAUDE.md).

## Services, fallbacks and coverage

A layer can name `fallbacks`: other services with the same or a similar product. `src/map/fallback.ts` decides when to
move on, `src/map/layerSync.ts` swaps the map layer, and `src/services/activeSources.ts` records which service is
drawing, so the legend, credit, version tag and description always speak about what is on the map. `gibs-wmts` tiles are
read, turned back into values with the service's colour map and painted in the layer's own palette, which is what makes the
palette editor, crop and values on click work ([src/map/CLAUDE.md](src/map/CLAUDE.md)).

`src/core/coverage.ts` works out which dates each service has, from config and from the files below.

## Data files shipped with the site

Some hosts send no CORS headers, so a browser cannot read them, and some facts (the newest date of a layer) are not worth
asking for on every visit. `public/snapshots/` holds such things as static files: first and newest dates, gaps, times of
day, and vector and point layers. The app reads them through `src/services/snapshots.ts` and copes when one is missing. The demo's are written
by hand; a site that needs fresh ones adds a job that writes them ([formats](public/snapshots/README.md)).

## UI and extension points

Components extend `MpElement` (`src/ui/base.ts`), receive the shared context (`src/ui/context.ts`: config, store,
map, status) and re-render when `watches(next, prev)` says their state slice changed. Extension points keep each feature in its own file:

- **Panels**: `registerPanel()` in `src/ui/panels.ts` adds a rail button and drawer panel; panels live in `src/ui/panels/` and are imported by `src/ui/panels/index.ts`.
- **Layer tools**: `registerLayerButton()` in `src/ui/layerTools.ts` adds a per-layer button (description, download, study copy) to the layer's row and card. Their code is in `src/ui/tools/`.
- **Legends**: layers we paint ourselves get their scale from their palette; others show `legend.url`. `registerLegendBuilder()` and `registerLegendCaption()` in `src/services/legend.ts` let a source type make its own.
- **Availability**: `registerAvailability()` in `src/services/availability.ts` tells the layer list that a source type's layer cannot be shown, and why.
- **URL fields**: `registerLayerField()` in `src/url/layerFields.ts` adds a per-layer value to the link.
- **Movable windows**: `src/ui/mp-float-window.ts` is a generic non-modal dialog (drag, keyboard move and resize, Esc, bottom sheet on phones). Geometry is in `src/ui/floatMath.ts`; sizes come from `app.json` `ui.windows.<id>`, never from components.

Colours come from the tokens in `src/theme.css`. Details and accessibility rules: [src/ui/CLAUDE.md](src/ui/CLAUDE.md).

## Config and schemas

All content lives in `public/config/`: `app.json`, the files it names (`layertree.json`, `palettes.json`, `services.json`,
`units.json`, `toolkit.json`, `userdata.json`, `tour.json`, `notices.json`) and `layers/*.json`. Each file names its JSON
Schema in `schemas/`, and `pnpm validate:config` (`scripts/validate-config.mjs`) checks schemas plus cross-file rules.
`pnpm build` runs it first. The site's name, description, contact and the text about it in Help come from `app.json` too.
See [public/config/CLAUDE.md](public/config/CLAUDE.md).

## Build and deploy

Vite builds `dist/` (`pnpm build`: validate config, type-check, bundle). `vite.config.ts` reads `BASE_PATH` so the
site can be served from a sub-path. `.github/workflows/ci.yml` runs the `check` job (config, format, types, lint,
unit tests, e2e) on pull requests. `.github/workflows/deploy.yml` publishes to GitHub Pages.

The deploy starts by hand only (`workflow_dispatch`), so nothing is published until someone runs it:

- The site root serves the latest GitHub release (`vX.Y.Z`), built from its tag, or `main` when there is none; `/next/`
  is a `noindex` preview of `main`. `APP_CHANNEL` (`release`, `next`, otherwise `dev`) is baked in by `vite.config.ts`;
  Help shows the version.
- Google Tag Manager is added to the release build only, and only when `app.json` `analytics.gtmId` is set (`build/gtm.ts`).
  It is `null` here.

## Testing

- **Unit** (Vitest, `pnpm test`): next to the code as `foo.test.ts`, and `scripts/**/*.test.mjs`. The pure layers (`core`, `time`, `url`) are tested in Node.
- **Boundaries** (`scripts/boundary.test.mjs`): no provider names in the code; `core`, `time` and `url` stay pure.
- **End to end** (Playwright, `pnpm test:e2e`): runs against the production build in `desktop` and `phone` (Pixel 7) projects. Map services are answered from fixtures and everything else is refused, so no network is needed. Tests drive the UI by role and label, check map pixels after `rendercomplete`, and run an axe scan on new panels. See [e2e/CLAUDE.md](e2e/CLAUDE.md).
- **Live** (opt-in, `LIVE=1 pnpm test`): `src/services/serviceRequests.live.test.ts` asks the real NASA GIBS. Not part of CI.
