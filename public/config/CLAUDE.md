# public/config: the app's data

Everything the app shows is defined here; `src/` has no layer ids and no provider names. The files in this repository are a
small neutral demo that uses every source type once; a site replaces them.

- Every file names its schema in `"$schema"`. `pnpm validate:config` checks the schemas plus the cross-file rules (unique ids and
  legacyIds, tree ids exist, palettes, units and services exist, default basemap exists).
- Adding a layer = adding JSON: an entry in `layers/*.json` and its id in `layertree.json`. A new `source.type` comes with
  a feature (`PortalApi.source`), and with a schema for it that `--source <schema file>` adds to the check.
- A portal that installs the base runs the same check as `map-portal-check-config`. It can add its own fields (`--layer`, `--app`) and files (`--schema`);
  a file that names a schema nobody has is an error.

## app.json

- `title`, `shortTitle`, `description` (page metadata), `about` (the text in Help), `contact` (who gets the email about missing
  data), `links`: everything that says whose site this is.
- `view`, `basemaps`, `defaultBasemap`, `featuredLayers` (one is picked at random for a first visit without a link).
- `layerFiles`, the other files by name (`toolkitFile`, `servicesFile`, ...), and `modules` to turn a panel off.
- `hosts.<host>`: `cors: true` only after you have seen an `Access-Control-Allow-Origin` response header; `service` ties its layers
  to an entry of `services.json`; `maxConnections` only for HTTP/1.1 hosts (see `src/map/CLAUDE.md`).
- `fallback`: when a layer moves on to its next service (`failures`, `timeoutMs`). After `timeoutMs` a click counts a silent service as failed too.
- `ui.look`: the portal's own colours. `accent` (buttons, the selected day, counts) and `tint` (the glass), each with `light` and `dark` as `#rrggbb`. Left out: neutral ones. The
  text on the accent is chosen by the code. The tint has to be near white and near black, or text on glass loses its contrast: the schema holds the limits, which `e2e/visual/contrast.spec.ts` measures.
- `ui.theme`: `system` lets the user choose light or dark in Help; `dark` or `light` fixes it and hides that choice.
- `ui.windows.<id>`: size (`width`, `height`, `minWidth`, `minHeight`), `phoneHeight` and first `anchor`/`x`/`y` of a movable window (`palette`).
- `ui.maxPanelHeight` (fraction of the portal's height, 0.3 to 1, default 0.6): tallest the left drawer may be on desktop (never below 240px; phones use the full sheet). `ui.legend.startCollapsed` (default true): the legend loads showing only its Legend (N) toggle and close button; phones always do.
- `ui.dateBar.collapseBelowHeight`: the portal's height (CSS px, default 420, 0 = off) below which the date bar retracts to its pill.
- `analytics.gtmId`: a Google Tag Manager id, or `null` for none (`build/gtm.ts`).

## Layers

Shapes are in `src/core/types.ts` and `schemas/layers.schema.json`.

- `version` (number only, no `v`) and `dataType` (`NRT`|`STD`) on a layer or fallback make the version tag; leave out what the
  provider does not state, and keep the version out of the title when the tag carries it.
- `status: "ended"` with a `statusNote` ("No data after 2020-04-04") for a product that stopped. `snapshots/latest.json` gives its first and last date.
- URL tokens: `{z}` (grid level + `grid.zoomOffset`), `{x}`, `{y}` (row from the top), `{-y}` (TMS row from the bottom), and
  time tokens `{YYYY} {MM} {DD} {YYYYMMDD} {DOY} {HH} {mm}`, the end of the window of time on the map; the window itself is
  `{start} {end} {days} {minutes}` and `{start:YYYY}` and so on ([table](../../src/time/CLAUDE.md)). For an EPSG:4326 `grid`, level z has tiles of `180/2^z`
  degrees and resolution `180/tileSize/2^z`. `time.step` drives the date bar (`PT10M` shows the time input), `time.lagMinutes`
  sets the default slot.
- `time.window`: the layer shows a whole window instead of the day or slot at its end. `{ "day": { "min": 1, "max": 31 } }` in days,
  `{ "minute": { "min": 10, "max": 1440 } }` in minutes, or both; minutes go with a step shorter than a day. The date bar then offers
  lengths. Its address needs `{start}`, `{days}` or `{minutes}`; `arcgis-image` gets the start and end in its `time` parameter.
- `gibs-wmts`: tiles whose colours we turn back into values. `colormap` is the service's colour map, `units` (`scale`, `offset`)
  converts its values to the layer's `style.units`.
- `style.outside` (`below`/`above`: `default`|`extend`|`transparent`): how values outside the range are drawn at first. `style.bands`: a few colour bands
  instead of a smooth palette.
- `fallbacks`: `{ service, source, product, differs, ... }`, tried in order when the layer's own source does not answer. Say in `differs` what a
  user should know about the stand-in.
- `downloads`: `{ id, label, help?, url, filename? }`. URL and file name take the time tokens and `{west} {south}
{east} {north}`; a URL with the extent tokens counts as a subset. `{start}` is the
  first day of the window, also for a layer that shows only the last one: use `{end}` for a file of one day.
- `legend.url`: a picture of the scale, for a layer whose service paints it. Layers we paint get their scale from their palette.
- `snapshot-vector` and `snapshot-points` name a file under `public/snapshots/`; if it is missing the layer list disables the layer with a reason.
  `snapshot-points` may carry `classes`, whose labels also make the legend.
- `attribution`: shown in the map's "Source:" line, in draw order after the basemap's, de-duplicated. Keep it short; no trailing full stop.
- `popup` (and `app.json` `ui.featurePopup`): `kml`, `snapshot-vector` and `snapshot-points` layers show `{name}`/`{@id}` and their sanitised description with no config; other families show nothing until `popup` is set; `popup: false` turns a layer off. Keys: `title` (templates, first non-blank wins), `fields` (`format`, `units`, `split`), `description` (`html`|`fields`|`text`|false), `hide`, `links` (a template that is a single `{field}` is used unencoded), `linksField`, `skip`, `query` (arcgis-mapserver: `layer`, `tolerancePx`, `maxRecords`), `live` (`url`, and `parser`: the name of a live reader that a feature brings; the demo has `usgs-iv` and `coops-latest` in `demo/liveReaders.ts`; an unknown name shows no reading). Services read by `query`/`live` need their host in `hosts` with `cors: true`.

## Other files

- `layertree.json`: groups → ordered layer ids. `units.json`: the full names behind unit tooltips.
- `palettes.json`: palette ids, labels and colours (`stops`); read them through `paletteFor()` (`src/core/palettes.ts`).
- `services.json`: who serves the layers; name, link, credit, licence, and the key it needs, if any.
- `toolkit.json`: modules of type `services` (layers to switch on), `links` and `info`. The panel is hidden when `modules.toolkit` is false.
- `userdata.json`: My data limits, the marker icons (24x24 SVG path data, optional `anchor`) and colours. `modules.userData` turns the panel off.
- `tour.json` and `notices.json`: see `src/ui/CLAUDE.md`. A tour step's `target` is a path of CSS selectors, each inside the shadow root of the previous match (`fallback` lists other paths); a step whose target is missing or hidden is skipped. `notices.json` ships empty; `start`/`end` are ISO dates (whole UTC days, `end` inclusive), critical notices are also listed in Help.

## Services that need a key

Some data services may one day answer only requests that carry a key. Each visitor uses **their own**: they paste it once, it stays in their browser, and it is never part of the repository, the build, the URL or a snapshot. No service in the demo needs one, so no key interface shows.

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
   - `hosts`: the only hosts that receive the key, over https only. List hosts exactly (no scheme or path; add `:port` only if it is not 443). A request to any other host goes without it.
   - `pattern` (optional): anchored regular expression that catches paste mistakes.

2. `app.json` → `hosts`: add each host, with `cors: true` only after checking the header, and `"service": "example-data"` so its layers are tied to the service (or set `"service"` on the layer or fallback).
3. `pnpm validate:config`.

**What the user sees.** A layer of that service requests nothing until a key is saved: a message says "<service> needs your own key" with an **Add key** button, and the layer counts as unavailable so that a fallback service can take over. The dialog links to `helpUrl`, shows `help`, and says where the key is kept and which hosts get it. Saving reloads the service's layers. Help gains a **Service keys** section to change or remove it (only the last 4 characters are shown).

**Limits, to tell users and to weigh before adopting a keyed service.** A query-string key is visible to the service (and its logs) and in the browser's own network log and console errors. localStorage is not encrypted: anyone using the same browser profile, and any script running on the site's origin, can read it. If storage is blocked or full, the key lasts until the tab is closed.

**Code.** `src/services/serviceKeys.ts` (storage, `applyKey`, redaction), `src/map/keyGate.ts`, `src/ui/tools/mp-key-dialog.ts`. A source factory passes every final request URL through `ctx.withKey` as a method (`ctx.withKey ? ctx.withKey(cfg, url, inst.uid) : url`; `undefined` means request nothing). Today `xyz-time` and `arcgis-image` do; **check that the source type you need does**, and do not use the keyed URL for anything shown, copied or saved. Legend images, point values and data download links do not add keys.
