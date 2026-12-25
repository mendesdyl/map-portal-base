# Architecture

A static site: no server of our own. The browser loads JSON config, builds one state object, and keeps the
URL, the map and the UI in step with it. About a ten minute read.

## Code layers

```
src/
  core/      store, actions, config loading, shared types   (no DOM, no OL, no Lit)
  time/      pure engine: date -> dated file URL            (no DOM, no OL, no Lit)
  url/       pure codec: state <-> query string             (no DOM, no OL, no Lit)
  services/  relay, snapshots, ERDDAP/THREDDS URL builders, URL sync, legends, data access
  map/       OpenLayers: map, one factory per source.type, layer sync
  ui/        Lit web components: shell, drawer, date bar, legend, panels
  main.ts    bootstrap
```

Dependencies point one way. `core`, `time` and `url` must never import `ol`, `lit` or the DOM, so they unit-test in Node.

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
code change. Legacy CoastWatch permalinks are still decoded. `src/services/urlSync.ts` handles history (push versus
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
2. A layer entry has a `source` with a `type` (for example `thredds-wms`, `xyz-time`, `arcgis`, `snapshot-vector`).
3. `src/map/registry.ts` maps each `source.type` to a factory (`registerLayerFactory`). The factories are in
   `src/map/sources/` and are imported for their side effect by `src/map/sources/index.ts`.
4. `src/map/layerSync.ts` watches `state.layers` and creates, updates, reorders and disposes OL layers. A factory only
   builds the layer and handles style and date updates; layerSync applies opacity, visibility and z-order for all.
5. `crossOrigin` is decided by `isCorsHost` in `src/core/config.ts`, which reads the host table in `app.json`.

Adding a layer is JSON. Adding a new family means a new factory file. Never branch on a layer id.

## Time

`src/time/` is a pure port of the original portal's `createFilename()`. A layer has a time template whose `code`
(`d`, `t`, `h`, `T`, ...) selects the rule, and `buildDatedPart` returns the file path and request params for a date.
`src/time/engine.ts` and `src/time/template.ts` hold the rules; `src/time/datedUrl.ts` joins them to a source base.
Everything is UTC calendar arithmetic. The date bar steps at the finest step among active layers, and sub-daily
layers snap to their slots. Tests compare against fixtures produced by running the original code; see
[src/time/CLAUDE.md](src/time/CLAUDE.md) for the rules and the original's bugs.

## Snapshots and the optional relay

Many NOAA hosts (THREDDS, ERDDAP, the CGIs, NDBC, NHC) send no CORS headers, so the browser cannot read them. Two ways round it:

- **Snapshots** (`public/snapshots/`): the deploy job (`.github/workflows/deploy.yml`, `pnpm snapshot`,
  code in `scripts/snapshot/`) fetches those sources server-side every 3 hours and on each deploy, and writes static JSON, GeoJSON and
  KMZ files: latest dates per layer, high-resolution sector lists, buoys, storms, fire, estuary and pond graphs.
  The app reads them through `src/services/snapshots.ts`. A failed source keeps its previous file; the files committed
  in the repo are the fallback and what dev and e2e use.
- **Relay** (`relay/`, optional): a Cloudflare Worker that proxies a short allow-list of NOAA hosts and adds CORS
  headers. It is off by default (`app.json` `relay.url` is `null`) and is used through `src/services/relay.ts`.
  It enables point values on click and interactive time-series charts. Without it those features show links and
  ERDDAP's own PNG graphs.

## UI and extension points

Components extend `MpElement` (`src/ui/base.ts`), receive the shared context (`src/ui/context.ts`: config, store,
map, status) and re-render when `watches(next, prev)` says their state slice changed. Extension points keep each feature in its own file:

- **Panels**: `registerPanel()` in `src/ui/panels.ts` adds a rail button and drawer panel; panels live in `src/ui/panels/` and are imported by `src/ui/panels/index.ts`.
- **Layer tools**: `registerLayerButton()` and `registerLayerEditor()` in `src/ui/layerTools.ts` add per-layer buttons and editors to the Active Layers panel (info, download, style editor). Their code is in `src/ui/tools/`.
- **Legends**: `registerLegendBuilder()` in `src/services/legend.ts`, one builder per source type, rendered by `src/ui/mp-legend.ts`.
- **Movable windows**: `src/ui/mp-float-window.ts` is a generic non-modal dialog (drag, keyboard move and resize, Esc, bottom sheet on phones). Geometry is in `src/ui/floatMath.ts`; sizes come from `app.json` `ui.windows.<id>`, never from components.

Colours come from the tokens in `src/theme.css`. Details and accessibility rules: [src/ui/CLAUDE.md](src/ui/CLAUDE.md).

## Config and schemas

All content lives in `public/config/` (`app.json`, `layertree.json`, `palettes.json`, `toolkit.json`, `userdata.json`,
`l2search.json`, `layers/*.json`). Each file names its JSON Schema in `schemas/`, and `pnpm validate:config`
(`scripts/validate-config.mjs`) checks schemas plus cross-file rules. `pnpm build` runs it first. `gridded.json` and
`swaths.json` are generated from `research/catalog/` by `pnpm gen:config`; hand edits go in `scripts/config-overrides.json`.
See [public/config/CLAUDE.md](public/config/CLAUDE.md).

## Build and deploy

Vite builds `dist/` (`pnpm build`: validate config, type-check, bundle). `vite.config.ts` reads `BASE_PATH` so the
site can be served from a sub-path. `.github/workflows/ci.yml` runs the `check` job (config, format, types, lint,
unit tests, e2e) on pull requests. `.github/workflows/deploy.yml` publishes to GitHub Pages.

The deploy runs on a published release, on every push to `main`, every 3 hours and by hand:

- The site root serves the latest GitHub release (`vX.Y.Z`), built from its tag; `/next/` is a `noindex` preview of
  `main`. `APP_CHANNEL` (`release`, `next`, otherwise `dev`) is baked in by `vite.config.ts`; Help shows the version.
- Snapshots are fetched at deploy time and copied into both builds, so a deploy carries fresh data without
  committing to the protected `main`.
- Google Tag Manager is injected into the release build only (`app.json` `analytics.gtmId`, `build/gtm.ts`).

## Testing

- **Unit** (Vitest, `pnpm test`): next to the code as `foo.test.ts`, and `scripts/**/*.test.mjs` and `relay/**/*.test.ts`. The pure layers (`core`, `time`, `url`) are tested in Node; fixtures from the original portal pin the time engine and data-access URLs.
- **End to end** (Playwright, `pnpm test:e2e`): runs against the production build in `desktop` and `phone` (Pixel 7) projects. Tests drive the UI by role and label, check map pixels after `rendercomplete`, and run an axe scan on new panels. See [e2e/CLAUDE.md](e2e/CLAUDE.md).
- **Live checks** (opt-in, `LIVE=1` or the `check:*-live` and `smoke:*` scripts): hit real NOAA services and write reports to `reports/`. They are not part of CI.
