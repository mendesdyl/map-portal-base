# public/config: the app's data

Everything the app shows is defined here; `src/` has no layer ids.

- `app.json`: view, basemaps, featured layers, relay URL (`null` = off), host CORS table, layer
  files to load, modules on/off.
- `app.json` `ui.windows.<id>`: size (`width`, `height`, `minWidth`, `minHeight`), `phoneHeight` and first `anchor`/`x`/`y` of the movable windows (`timeseries`, `l2results`).
- `app.json` `ui.maxPanelHeight` (fraction of window height, 0.3 to 1, default 0.6): tallest the left drawer may be on desktop (never below 240px; phones use the full sheet). `ui.legend.startCollapsed` (default true): the legend loads showing only its Legend (N) toggle and close button; phones always do.
- `app.json` `ui.dateBar.collapseBelowHeight`: viewport height (CSS px, default 420, 0 = off) below which the date bar retracts to its pill.
- `layertree.json`: drawer groups → ordered layer ids.
- `palettes.json`: palette ids, labels and swatch colours. `stops` are the portal's original colours (used to repaint
  stand-in services); `hostStops.<host>` are what that server draws for the same name, where it differs clearly. Both come
  from `scripts/gen-palette-stops.mjs`; read them through `paletteFor()` (`src/core/palettes.ts`).
- `layers/*.json`: `{ "layers": [LayerConfig, ...] }`. Shapes are in `src/core/types.ts` and
  `schemas/`. `gridded.json` and `swaths.json` are **generated** by `pnpm gen:config` from
  `research/catalog/`; hand edits go in `scripts/config-overrides.json`, or they're lost on regeneration.
- `version` (number only, no `v`) and `dataType` (`NRT`|`STD`) on a layer or fallback make the version tag; leave out
  what the provider does not state. Generated layers get them from `scripts/config-versions.json`; keep the version out
  of the title when the tag carries it.
- `erddap-picture` sources (servers without CORS) carry their grid, colour bar and time of day here: see `src/map/CLAUDE.md`.
- Every file names its schema in `"$schema"`. `pnpm validate:config` checks the schemas plus the
  cross-file rules (unique ids and legacyIds, tree ids exist, palettes exist, default basemap exists).
- Adding a layer = adding JSON. If it needs a new `source.type`, that's a code change in
  `src/map/sources/`.
- `hosts.<host>.outsideRange: true` means the host's WMS honours BELOWMINCOLOR/ABOVEMAXCOLOR (verified in `reports/palette-params-live.md`); the "outside the range" control is hidden for other hosts. A layer's `style.outside` (`below`/`above`: `default`|`extend`|`transparent`) sets its default.
- Hosts: add any new host to `app.json` `hosts` with `cors: true` only after checking for an
  `Access-Control-Allow-Origin` response header.
- `layers/imagery.json` is **hand-curated** (10 entries, not generated): the OCView and GOES true-colour
  layers (`legacyId` = the portal's old radio id). The special imagery (DNB, NNVL) lives in generated
  `gridded.json` and is set through `scripts/config-overrides.json`. Imagery layers stack like any other:
  unlike the portal's radio groups, they set no `exclusiveGroup`.
- `xyz-time` URL tokens: `{z}` (grid level + `grid.zoomOffset`), `{x}`, `{y}` (row from the top), `{-y}`
  (TMS row from the bottom), and time tokens `{YYYY} {MM} {DD} {YYYYMMDD} {DOY} {HH} {mm}`. Level z has
  tiles of `180/2^z` degrees and resolution `180/tileSize/2^z`. `time.code` is informational for these;
  `time.step` drives the date bar (`PT10M` shows the time input), `time.lagMinutes` sets the default slot.
- `layers/reference.json` is **hand-written** (the catalog has no reference layers). `snapshot-vector` layers name a file under `public/snapshots/`; if it is missing the layer list disables the layer with a reason.
- **Credits (`attribution`)**: shown in the map's "Source:" line, in draw order after the basemap's, de-duplicated. Gridded and swath
  credits are derived by the generator (`CREDIT_RULES` and `SWATH_CREDIT_RULES` in `scripts/gen-config.mjs`: serving host first, then
  product family from the portal id; fallback "NOAA CoastWatch"). Change a single layer through `config-overrides.json`
  (`"attribution": "..."`). Hand-written layers (imagery, reference) carry their own. Keep credits short; no trailing full stop.
- **Toolkit** (`toolkit.json`, schema `toolkit.schema.json`, named by `app.json` → `toolkitFile`; panel hidden when `modules.toolkit` is false): modules of type
  `services` (layers to add), `links`, `info` and `points`. A `points` module names a `snapshot-points` layer and a series snapshot
  (`epa-series.json`, `sdd-series.json`, written by `scripts/snapshot`) and defines its graphs. The layers it names live in `layers/toolkit.json`
  (hand-written, group `toolkit`, also listed in `layertree.json`). `snapshot-points` layers may carry `classes` (a class-break renderer whose labels
  also make the legend in the panel).
- `userdata.json` (schema `userdata.schema.json`, named by `app.json` `userDataFile`): My data limits, the 30 marker icons (24x24 SVG path data, optional `anchor`) and colours. `modules.userData` turns the panel off.
- `tour.json` (schema `tour.schema.json`, `app.json` `tourFile`) and `notices.json` (schema `notices.schema.json`, `noticesFile`): see `src/ui/CLAUDE.md`. A tour step's `target` is a path of CSS selectors, each inside the shadow root of the previous match (`fallback` lists other paths); a step whose target is missing or hidden is skipped. `notices.json` ships empty; `start`/`end` are ISO dates (whole UTC days, `end` inclusive), critical notices are also listed in Help.
- **Feature popups (`popup` on a layer, `app.json` `ui.featurePopup`).** `kml` and `snapshot-vector` layers show `{name}`/`{@id}` and their sanitised description with no config; other families show nothing until `popup` is set; `popup: false` turns a layer off. Keys: `title` (templates, first non-blank wins), `fields` (`format`, `units`, `split`), `description` (`html`|`fields`|`text`|false), `hide`, `links` (a template that is a single `{field}` is used unencoded), `linksField`, `skip`, `query` (arcgis-mapserver: `layer`, `tolerancePx`, `maxRecords`), `live` (`usgs-iv`|`coops-latest`). Services read by `query`/`live` need their host in `hosts` with `cors: true` (checked for `Access-Control-Allow-Origin`). Swath and EEZ popups are set in `scripts/config-overrides.json` (merged into the generated files).

## Services that need a key

Some data services may one day answer only requests that carry a key. Each visitor uses **their own**: they paste it once, it stays in their browser, and it is never part of the repository, the build, the URL or a snapshot. As of 2026-12-24 NASA GIBS, Copernicus Marine WMTS, West Coast ERDDAP, NNVL and CoastWatch THREDDS answered without a key, so no service in config has one and no key interface shows.

**Never put a key in config, in a source URL or in the repository.** Adding a key requirement is JSON only:

1. `services.json`: add `key` to the service.

   ```json
   {
     "id": "example-data",
     "name": "Example Data Service",
     "shortName": "Example Data",
     "url": "https://data.example.org/",
     "key": {
       "label": "API key",
       "help": "Free after registering. The key arrives by email.",
       "helpUrl": "https://data.example.org/register",
       "in": "query",
       "name": "api_key",
       "hosts": ["tiles.example.org"],
       "pattern": "^[A-Za-z0-9]{32}$"
     }
   }
   ```

   - `in: "query"` adds `name=<key>` to the request. `in: "token"` replaces `{key}` where you wrote it in a source URL (for example `https://tiles.example.org/{key}/{z}/{y}/{x}.png`); `name` is not needed.
   - `hosts`: the only hosts that receive the key, over https only. List hosts exactly (no scheme or path; add `:port` only if it is not 443). A request to any other host goes without it, so a relay never gets it.
   - `pattern` (optional): anchored regular expression that catches paste mistakes.

2. `app.json` → `hosts`: add each host, with `cors: true` only after checking the header, and `"service": "example-data"` so its layers are tied to the service (or set `"service"` on the layer or fallback).
3. `pnpm validate:config`.

**What the user sees.** A layer of that service requests nothing until a key is saved: a message says "<service> needs your own key" with an **Add key** button, and the layer counts as unavailable so that a fallback service can take over. The dialog links to `helpUrl`, shows `help`, and says where the key is kept and which hosts get it. Saving reloads the service's layers. Help gains a **Service keys** section to change or remove it (only the last 4 characters are shown).

**Limits, to tell users and to weigh before adopting a keyed service.** A query-string key is visible to the service (and its logs) and in the browser's own network log and console errors. localStorage is not encrypted: anyone using the same browser profile, and any script running on the site's origin, can read it. If storage is blocked or full, the key lasts until the tab is closed.

**Code.** `src/services/serviceKeys.ts` (storage, `applyKey`, redaction), `src/map/keyGate.ts`, `src/ui/tools/mp-key-dialog.ts`. A source factory passes every final request URL through `ctx.withKey` as a method (`ctx.withKey ? ctx.withKey(cfg, url, inst.uid) : url`; `undefined` means request nothing). Today `xyz-time` and `arcgis-image` do; **check that the source type you need does**, and do not use the keyed URL for anything shown, copied or saved. Legend images, point values and data download links do not add keys.
