# Architecture

The base of a static map site: no server of our own, and no data provider in the code. The browser loads JSON config, builds one state object, and keeps the
URL, the map and the UI in step with it. About a ten minute read.

## Code layers

```
src/
  core/      store, actions, config loading, shared types   (no DOM, no OL, no Lit)
  time/      pure: the window of time, and its address      (no DOM, no OL, no Lit)
  url/       pure codec: state <-> query string             (no DOM, no OL, no Lit)
  services/  snapshots, coverage, service requests, URL sync, legends, downloads, user data
  map/       OpenLayers: map, one factory per source.type, layer sync
  ui/        Lit web components: shell, drawer, date bar, legend, panels
  features/  the built-in source types, panels and layer buttons, as features
  startPortal.ts  puts one portal together in one element
  index.ts   the public entry: startPortal, the built-in features, the types
testing/     what a portal's tests need                  (public, like index.ts)
build/       the Vite plugin (public) and its parts
demo/        the demo: main.ts starts it, with a feature of its own
templates/   the starter: a portal that installs the base as a package
```

Dependencies point one way. `core`, `time` and `url` must never import `ol`, `lit` or the DOM, so they unit-test in Node.
`scripts/boundary.test.mjs` fails when they do, when a folder imports from one above it (types count too), and when a data
provider's name appears in `src/`.

```mermaid
flowchart LR
  features --> ui
  features --> map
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

`src/startPortal.ts` is the only place that wires everything together.

## One portal, its features and its state

```ts
import { layerTools, standardPanels, standardSources, startPortal } from "map-portal-base";
import "map-portal-base/theme.css";

const portal = await startPortal({
  mount: document.getElementById("portal"), // the portal fills it, so give it a size
  configUrl: "/config/",
  features: [standardSources(), standardPanels(), layerTools(), myFeature()],
});
portal.dispose(); // takes everything off the page again
```

A **feature** is `{ id, setup(api) }`. `setup` runs once, before the config loads, and the `PortalApi` it gets is the only way to
extend a portal. The built-in features in `src/features/` use nothing else; each takes `{ omit: [...] }`, so a portal can leave a
part out or bring its own under the same name.

| `PortalApi`                      | Adds                                                                                       |
| -------------------------------- | ------------------------------------------------------------------------------------------ |
| `source(type, factory, traits?)` | how layers with this `source.type` are drawn; traits say what the UI may offer for them    |
| `legend(type, build)`            | an image, caption or colour classes in the legend                                          |
| `identify(provider)`             | an answer to a click on the map: a value or features                                       |
| `availability(provider)`         | a reason why a layer of a type cannot be shown                                             |
| `liveReader(name, read)`         | how to read a service's latest reading, for layers that name it in `popup.live.parser`     |
| `tool(tool)`                     | a button over the map, or with `scope: "layer"` a button on every layer that it applies to |
| `panel(panel)`                   | a drawer panel with its rail button                                                        |
| `timeControl(control)`           | what stands in the place of the date bar, for example a timeline; one in a portal          |
| `urlField(field)`                | one more value per layer in the link                                                       |

A name or shortcut that is taken is an error that names both features. A layer whose source type nobody brought gets a message,
and the others go on. A part that throws later takes nothing with it but itself: the console names the feature, and where the
user meets it (a legend, a button, a panel, a row in the popup) it says so. The console gets the error as text with the user's
keys taken out, like the messages on the screen (`services/report.ts`; for a feature's own errors `ctx.report(what, error)`).

`mount` must be in the page. `signal` in the options takes the portal away at once, like `dispose()`, also while it starts; then
`startPortal` rejects with the signal's reason. A config file that does not arrive within 15 seconds is an error. `dispose()` runs
every step and then reports the errors together.

**Several portals on a page.** Each `startPortal` call makes its own registry (`src/ui/registry.ts`) and its own context
(`src/ui/context.ts`); there is nothing to register with outside it. So:

- The second portal needs an `id`. It prefixes the names of what is kept in the browser (`mp.cart` becomes `<id>:mp.cart`).
- One portal keeps its state in the page's address; the others start with `urlSync: false`.
- A component never looks for elements in `document` and never sends window events: it asks `ctx.shell`, `ctx.tour` or
  `ctx.scope`. `Scope.hears(event)` says whether a key pressed on the page is for this portal: it happened inside, or outside all of
  them and this one was last pressed or focused (the first one when none was). `Scope.signal` ends its listeners.
- Module-level state is allowed only for caches of what an address gives anybody and for counters. `scripts/boundary.test.mjs` has the
  list. What came back for a user's key, or a request that failed, stays in its portal.
- **Any size from 320 px wide.** The layout follows the portal's own box (container queries, `cqw`, `cqh`), not the window. Give the mount
  a size: the portal fills it. At 720 px and narrower it uses the phone layout. The page around it is never styled: `theme.css` has no rule
  for `html` or `body`.

**A source type that draws features** says how their data is doing. Its `LayerHandle` has `dataAt(place)` for that: nothing when the
data for the place is there, `failed(why)` when it could not be loaded, `{ kind: "unknown" }` when it came and does not say what
there is (a KML file that only links to other files), a promise of one of these while it loads.
`createLayerData()` keeps the account, also for data that loads by area: a place counts as loading until an area around it has
arrived. Such a loader has to pause by itself after a failure: OpenLayers asks for the area again on every frame. The built-in ones share
`src/map/areaLoads.ts` for that, with `ctx.turns`. When the data is always there, give `() => undefined`. Without `dataAt` nobody knows whether the data came: a click still
shows the features that are drawn, but where there are none the layer is left out of "Nothing here", and out of the failures too.
That is right for pictures, which have no features to look for; also for one that takes over from a layer that has.

```ts
api.source("my-points", (cfg) => {
  const source = new VectorSource();
  const data = createLayerData();
  const all = data.load(); // or load(extent) in a loader that asks for one area at a time
  readPoints(cfg).then(
    (features) => (source.addFeatures(features), all.done()),
    (e) => all.failed(whyNoAnswer(e)),
  );
  return { layer: new VectorLayer({ source }), update() {}, dataAt: data.dataAt, dispose: data.dispose };
});
```

**Checking the config of a feature's source type.** The feature ships a JSON Schema for its `source`, and
`map-portal-check-config --source <schema file>` (here `pnpm validate:config`) adds it to `schemas/layers.schema.json`. `src/fixtures/pinsFeature.ts` with
`pins.source.schema.json` is a complete small example: a source type with its legend, click, link value, button and panel.
A live reader is named with `--reader <name>`; a layer that names another one in `popup.live.parser` is an error. `--layer` and `--app` add
fields of a portal's own to every layer and to `app.json`, `--schema` brings the schema of a config file of its own.

## State and the URL

`src/core/store.ts` is a small typed pub/sub over an immutable `AppState` (types in `src/core/types.ts`,
defaults in `src/core/initialState.ts`). State changes are pure functions in `src/core/actions.ts`
(add or toggle a layer, set the window of time, update a style) applied with `store.update(...)`. Components never mutate state.
A listener may update the store too: everybody hears of that change after the one it answers. An error in a listener keeps nothing from
the others and goes to the console through `ctx.report`; whoever made the change does not see it. More than 1000 changes in a row, as when two
listeners keep correcting each other, end in an error. Many changes belong in one `update()`: every one tells every listener, and the map and
the address follow each.

The URL is the serialization of the state. `src/url/codec.ts` encodes and decodes the query string
(`?v=lon,lat,zoom&d=window&bm=basemap&l=layer:field=value`). Per-layer fields (opacity, palette, range, pinned window)
are listed in `src/url/layerFields.ts` and a feature can add its own, so the codec is generic: a layer added in config is addressable with no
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
3. The portal's registry gives the factory for a `source.type` (type `LayerFactory` in `src/map/registry.ts`). The built-in ones are
   in `src/map/sources/` and are brought by `src/features/standardSources.ts`.
4. `src/map/layerSync.ts` watches `state.layers` and creates, updates, reorders and disposes OL layers. A factory only
   builds the layer and handles style and date updates; layerSync applies opacity, visibility and z-order for all.
5. `crossOrigin` is decided by `isCorsHost` in `src/core/config.ts`, which reads the host table in `app.json`.

Adding a layer is JSON. Adding a new family means a feature that brings the source type. Never branch on a layer id.

## The projection

The map is drawn in `app.json` `map.projection`: `EPSG:3857` (Web Mercator) unless given, or `EPSG:4326`. `viewProjection`
(`src/map/projection.ts`) is the one place that hands it out, and `src/core/projection.ts` says the same for code without
OpenLayers; a test holds the two together. Places in the state, in links, in config and in files are always longitude and
latitude.

A zoom level is as wide in both: at zoom 0 the world is 256 px wide, so a pixel at zoom `z` is `360 / 256 / 2^z` degrees in
`EPSG:4326`, and the same link shows about the same area at the equator. Away from it a pixel in degrees keeps its height on
the ground and shrinks only in width, which is why tolerances are worked out from `groundPixel`.

Tiles keep their own grid: a source names its `projection`, `tileSize` and `grid`, and OpenLayers reprojects what is not in
the map's projection. The config check refuses a grid that cannot fit its projection and mentions tiles that are reprojected.

## Time

The state has one window of time, `state.when`, and nothing else says a date:

```ts
type When =
  | { unit: "day"; end: IsoDate; days: number } // 1 to 31 whole days, the last one is `end`
  | { unit: "minute"; end: IsoInstant; minutes: number }; // 10 to 1440 minutes up to `end`
```

Everything is UTC, no window ends in the future, and one that gets another length keeps its end. In the link it is
`d=2026-12-12,7d` or `d=2026-12-12T18:30Z,1440m`. A study copy is pinned to a window of its own (`inst.when`).

What a layer shows of it (`layerWindow` in `src/time/layerWindow.ts`):

- **One day or one slot**, the one at the end of the window. This is every layer whose config says nothing else, also one with a
  step of a month or a year.
- **The whole window**, when its config has `time.window` with the lengths it takes: days, minutes or both. For a length it cannot
  do it shows the nearest one it can, and a message says so (`src/services/windowNotices.ts`).

A layer that shows less than it is asked for names the window it shows on its card and in the legend, whether it takes a window
or not.

"The latest day" depends on the clock, so the map works the window out once, when it draws the layer. `ctx.active.shown()`
(`src/services/activeSources.ts`) gives it to everything that speaks about the layer: a click, the legend, a study copy, a download, the dates.
It stays the same until something else is asked of the layer, and then they all move along.

A factory, a legend, a click, an availability check and `urlField` get the window as `when`. Factories, legends and clicks get
what the layer shows, so they never have to work it out; availability checks and `urlField` get the one that is asked for.

A layer's URL carries its own tokens (`{YYYY}-{MM}-{DD}`, `{HH}{mm}`, `{start}`, `{end}`, `{days}`, ...); `src/time/template.ts` fills
them. A layer's `time.step` (`P1D`, `PT1H`, `PT10M`) says how often it has data. The date bar steps at the finest step among the active
layers, and sub-daily layers snap to their slots. See [src/time/CLAUDE.md](src/time/CLAUDE.md).

## Services, fallbacks and coverage

A layer can name `fallbacks`: other services with the same or a similar product. `src/map/fallback.ts` decides when to
move on, `src/map/layerSync.ts` swaps the map layer, and `src/services/activeSources.ts` records which service is
drawing and which window, so the legend, credit, version tag and description always speak about what is on the map. `gibs-wmts` tiles are
read, turned back into values with the service's colour map and painted in the layer's own palette, which is what makes the
palette editor, crop and values on click work ([src/map/CLAUDE.md](src/map/CLAUDE.md)).

`src/core/coverage.ts` works out which dates each service has, from config and from the files below.

## Data files shipped with the site

Some hosts send no CORS headers, so a browser cannot read them, and some facts (the newest date of a layer) are not worth
asking for on every visit. `public/snapshots/` holds such things as static files: first and newest dates, gaps, times of
day, and vector and point layers. The app reads them through `src/services/snapshots.ts` and copes when one is missing. The demo's are written
by hand; a site that needs fresh ones adds a job that writes them ([formats](public/snapshots/README.md)).

## UI and extension points

**Time control.** A feature may bring one control that stands in the place of the date bar (`PortalApi.timeControl`). It reads
and sets the time only through `state.when`. The portal draws the rest as for the date bar (`src/ui/timeBar.ts`): the surface,
the pill, the keys `[` and `]`, and its room in a small window. If it cannot be shown, a message says so and the date bar
stands there instead.

Components extend `MpElement` (`src/ui/base.ts`), receive their portal's context (`src/ui/context.ts`: config, store,
map, status, registry, shell and the rest) and re-render when `watches(next, prev)` says their state slice changed. What a feature can add is in
the table above. Where the built-in parts are:

- **Panels**: `src/ui/panels/`, listed in `src/features/standardPanels.ts`. All but Layers and Basemaps load on first use.
- **Layer tools** (description, palette, download, cart, study copy): `src/ui/tools/`, listed in `src/features/layerTools.ts`. They show on the layer's row and card.
- **Legends**: layers we paint ourselves get their scale from their palette; others show `legend.url`, or what their type's legend builder gives.
- **Clicks**: `src/map/identify.ts` asks every provider that applies. Each keeps its own `Answer` (`src/core/answer.ts`: ok, none or failed), so a service that did not answer is named and never reads as "nothing here". The popup accounts for all of them from the start (checking, nothing here, or why there is no answer), and a silent one counts as failed after `fallback.timeoutMs`. A layer that draws features from data it loads says through `LayerHandle.dataAt(place)` whether that data is there, and the answer waits for it; one that has no `dataAt` is not mentioned where nothing of it is drawn (see above). A provider of features may return `{ kind: "unknown" }` as well, when it cannot say whether there is something: then its layer is left out, and a box that has nothing else to say closes.
- **Movable windows**: `src/ui/mp-float-window.ts` is a generic non-modal dialog (drag, keyboard move and resize, Esc, bottom sheet on phones). Geometry is in `src/ui/floatMath.ts`; sizes come from `app.json` `ui.windows.<id>`, never from components.

Every colour, size and duration is a token in `src/ui/theme/tokens.css`; a portal sets its accent and tint in `app.json` `ui.look`, or any token in its
own CSS. `src/ui/theme/glass.ts` is the one look of what floats on the map, and `src/ui/theme/display.ts` picks its version (glass, solid or high
contrast; light or dark; moving or still) from the system's settings and the user's choice in Help. Details and accessibility rules: [src/ui/CLAUDE.md](src/ui/CLAUDE.md).

## Config and schemas

All content lives in `public/config/`: `app.json`, the files it names (`layertree.json`, `palettes.json`, `services.json`,
`units.json`, `toolkit.json`, `userdata.json`, `tour.json`, `notices.json`) and `layers/*.json`. Each file names its JSON
Schema in `schemas/`, and `pnpm validate:config` (`scripts/validate-config.mjs`) checks schemas plus cross-file rules.
`pnpm build` runs it first. The site's name, description, contact and the text about it in Help come from `app.json` too.
See [public/config/CLAUDE.md](public/config/CLAUDE.md).

## The package

A portal of its own installs the base as a package and lives in another repository. `templates/starter` is the smallest one: a config
folder, one feature, its own colours, its own tests. The package is one file, attached to a GitHub release; it is not on npm
(`private` in `package.json` keeps it from getting there by accident).

**What is public.** These entry points, and nothing else can be imported:

| Import                                  | What it is                                                                                                                                                                |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `map-portal-base`                       | `src/index.ts`: `startPortal`, the built-in features, what a feature needs, the types                                                                                     |
| `map-portal-base/theme.css`             | the styles, imported once by the portal; with OpenLayers' own                                                                                                             |
| `map-portal-base/vite`                  | `mapPortal()`, the Vite plugin: page title and text from `app.json`, build info, one copy of `ol`/`lit`                                                                   |
| `map-portal-base/testing`               | for a portal's tests: `clickAt` for a click answer without a map; `mockNetwork`, `openPortal`, `portalState`, `waitForRender`, `makePng` for Playwright; `createRegistry` |
| `map-portal-base/schemas/*.schema.json` | the JSON Schemas of the config files                                                                                                                                      |
| `map-portal-check-config` (command)     | checks a config folder; `--help` lists how a portal adds its own source types, readers, fields and files                                                                  |

Public too, because portals and their visitors hold on to them: the format of the config files, the addresses that `src/url/` writes (a
link keeps working), and the CSS variables in `src/ui/theme/tokens.css`. **Not public**, and free to change in any version: the names,
attributes and insides of the `mp-*` elements, class names, ids, the wording of the interface, other files in the package, and
`window.__mp` of the demo. A portal's tests find things by role and label, or through `map-portal-base/testing`.

Two exports have a public part and one that may change in any version:

- **The context** that tools, panels and windows get. Public is what the type `PortalContext` has: `config`, `store`, `map`, `scope`, `shell`,
  `storage`, `status`, `report`, `active` and `display`. The rest of `AppContext` is for the built-in features. Write
  `run(ctx: PortalContext) { … }` and the compiler refuses the rest. If a portal needs more, move it to `PortalContext` here first.
- **`MpFloatWindow`**: public are `ctx`, `windowId`, `heading`, `closeLabel`, `spec` and `trigger`, the default slot and the event `close`.

**How it is made.** `pnpm package` (`scripts/package/build.mjs`) compiles every module that an entry point reaches, one file each and not
bundled, so a portal's own build leaves out what it does not use. The files under `ui/` define elements and are marked in `sideEffects`.
Adding to the public API means exporting it from `src/index.ts` or `testing/index.ts`. `scripts/package/check.mjs` holds the packed file to
a list of what may be in it and to a budget; `scripts/package/try-starter.mjs` installs it in a copy of the starter outside this
repository and runs the starter's checks and browser tests.

**One copy of OpenLayers, Lit and the base.** A portal imports all three itself, and so may the packages that its features come from. With a
second copy of the first two `instanceof` fails and elements stop updating, without a message; a second base defines its elements again, which the
browser refuses. So OpenLayers and Lit are peer dependencies: the portal installs them, the base brings none. A package with a feature does the same
with all three. `mapPortal()` also tells Vite to look for them in the portal only, whatever version such a package brings along: the portal's version
counts. When a second copy gets in after all, say through an import by path, the build fails and names both places. The dev server does
not check that: its page stays blank, and the console of the browser and of the server says `NotSupportedError … the name "mp-…" has already been used`.
What only the base uses (`ajv`, `ajv-formats`, `dompurify`, `fflate`) is a normal dependency. `vite` and `@playwright/test` are optional peers.

**Working on the base and a portal together.** `BASE_SRC=../map-portal-base pnpm dev` in the portal takes the base from the source in
that folder instead of the package; `pnpm build` and `pnpm test` know it too. Types, the config check and the Playwright helpers still come
from the installed package: `pnpm package` here and `pnpm add <that file>` there brings those along.

### Versions

The version is in `package.json` and nowhere else; a release is the tag `vX.Y.Z` on a commit of `main`. While it starts with 0:

- a **minor** version (0.3 to 0.4) may break something public. Its notes say so under "How to move", one line for each break;
- a **patch** (0.3.0 to 0.3.1) does not.

Those lines come from the commits since the last release: one that breaks something public has a `!` after its type, and a footer
`BREAKING CHANGE: <what a portal has to do>`.

### Updating a portal

1. Read "How to move" in the notes of every version after yours.
2. `pnpm add <address of the new file>`: the notes of the release have the line to copy. `package.json` then names the version, and
   `pnpm-lock.yaml` the hash of the file. Commit both: from then on an install refuses any other file at that address.
3. Run the portal's own checks. The config check comes with the package, so it knows the new version's fields.

### Releasing

1. In a pull request: the new `version` in `package.json`, and the same in the address in `templates/starter/package.json` (a test compares them).
2. `pnpm release:dry` runs everything but publishing and leaves the files in `release/`, the notes among them.
3. After the merge, push the tag `vX.Y.Z`. `.github/workflows/release.yml` stops unless the tag is the version and the commit is on `main`, runs every
   check of a pull request, and makes the release with the package, the starter, their SHA-256 and the notes. Only its last job may write,
   and that one runs no code of this repository. Started by hand, the workflow is a dry run.
4. When it stops after the tag was pushed, there is a tag without a release. If the cause is not in the code, such as a network that was down, run
   the failed jobs again on GitHub. Otherwise leave the tag where it is, mend the cause in a pull request with the next version, and tag that. Its
   notes begin at the last release, not at the last tag, so they have the changes of the version that failed too.

## Build and deploy

Vite builds the demo into `dist/` (`pnpm build`: validate config, type-check, bundle). `vite.config.ts` reads `BASE_PATH` so the
site can be served from a sub-path. `.github/workflows/deploy.yml` publishes to GitHub Pages.

`.github/workflows/ci.yml` runs on pull requests: format, types, lint and unit tests; the package with the starter; the browser tests in
parts; the tests of the look. The job `check` comes last and is green only when every other one succeeded, so it is the one to require.
`scripts/ci.test.mjs` holds it to that. After more browser tests, add a part to the matrix rather than minutes to each.

The deploy starts by hand only (`workflow_dispatch`), so nothing is published until someone runs it:

- The site root serves the latest GitHub release (`vX.Y.Z`), built from its tag, or `main` when there is none; `/next/`
  is a `noindex` preview of `main`. `APP_CHANNEL` (`release`, `next`, otherwise `dev`) is baked in by `vite.config.ts`;
  Help shows the version.
- Google Tag Manager is added to the release build only, and only when `app.json` `analytics.gtmId` is set (`build/gtm.ts`).
  It is `null` here.

## Testing

- **Unit** (Vitest, `pnpm test`): next to the code as `foo.test.ts`, and `scripts/**/*.test.mjs`. The pure layers (`core`, `time`, `url`) are tested in Node.
- **Boundaries** (`scripts/boundary.test.mjs`): no provider names in the code; `core`, `time` and `url` stay pure; folders import in one direction; the demo uses only `src/index.ts`; no `register*` exports, no lookups in `document`, and no module-level state outside a short list.
- **Two portals** (`src/startPortal.test.ts`, `e2e/two-portals.spec.ts`): two portals with different features and config on one page, and one going on after the other is disposed of.
- **End to end** (Playwright, `pnpm test:e2e`): runs against the production build in the projects `desktop` and `phone` (Pixel 7), and `look` and `pictures` for `e2e/visual/`. Map services are answered from fixtures and everything else is refused, so no network is needed. Tests drive the UI by role and label, check map pixels after `rendercomplete`, and run an axe scan on new panels. See [e2e/CLAUDE.md](e2e/CLAUDE.md).
- **Package** (`scripts/package/`, CI job "package and starter"): the packed file in a clean copy of the starter, with its checks and browser tests, once on the package and once on the source with `BASE_SRC`.
- **Live** (opt-in, `LIVE=1 pnpm test`): `src/services/serviceRequests.live.test.ts` asks the real NASA GIBS. Not part of CI.
