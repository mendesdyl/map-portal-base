# src/map: OpenLayers

- The view is EPSG:3857. `createMap` wires view ⇄ store (`moveend` → `setView`; store → `view.animate`).
- **Layer families are factories registered by `source.type`** in `registry.ts`. Add a family by writing
  `sources/<family>.ts` that calls `registerLayerFactory(type, factory)` and importing it from
  `sources/index.ts`. Never branch on a layer id.
- `layerSync.ts` owns create / update / reorder / dispose. Factories only build the OL layer and
  implement `update(inst, state)` for style and date changes. Opacity, visibility and z-index are
  applied by layerSync for every layer.
- A date-pinned instance (`inst.date`) ignores app date changes; resolve the effective date as
  `inst.date ?? state.date`.
- `crossOrigin`: use `isCorsHost(app, url)` from `core/config`. Never hard-code `"anonymous"` for
  NOAA hosts; non-CORS hosts (THREDDS, oceanwatch GOES tiles) break with it.
- Report loading through `ctx.status` (`busy` on start, clear or `info` when done, `error` on
  failure), keyed by `inst.uid`.
- OL's `Map` defaults interactions to `onFocusOnly`; we pass `defaultInteractions({ onFocusOnly: false })`
  so the first drag works. Keep it that way.
- **THREDDS legend text colour (verified live 2026-12-14).** ncWMS ignores `LEGEND_OPTIONS=fontColor:...`
  (the original portal's parameter): the PNG is byte-identical with or without it. The text colour is
  chosen by the server from the background: default (no `TRANSPARENT`) is an opaque black background
  with white text; `TRANSPARENT=true` is a transparent background with white text (invisible on a light
  surface); `BGCOLOR=0xFFFFFF` gives an opaque white background with black text (any light `BGCOLOR` flips
  the text to black). `legendUrlFor` therefore sends `BGCOLOR=0xFFFFFF` and drops `TRANSPARENT` and
  `LEGEND_OPTIONS`, and the image sits on `--mp-legend-img-bg` (white in both themes). Don't add
  `TRANSPARENT=true` back to legend URLs.
- Heavy parsers stay out of the entry bundle: `sources/vectorParse.ts` (KML/KMZ via fflate, GeoJSON) is loaded with `await import()` inside the loaders. `snapshot-vector` and `snapshot-points` availability reads `snapshots/index.json` once (cached by the client); it never sends HEAD requests.
- **Crop (two layers, two requests per tile).** ncWMS has no crop parameter, so a thredds-wms instance with `inst.crop` (URL `c=lo,hi`, only where `supportsOutsideRange`, see `activeCrop` in `threddsParams.ts`) is drawn as a pair: the _colour_ layer (a `companions` layer in the handle, the normal request on the colour range, its canvas hidden with `visibility:hidden` in its `postrender`) and the _mask_ layer (`handle.layer`, `getCropMaskParams`: COLORSCALERANGE = the crop window, BELOWMINCOLOR/ABOVEMAXCOLOR = transparent). In the mask's `postrender` the colour canvas is drawn onto it with `source-in`, so the original colours remain only where the mask has pixels; `drawImage` of a tainted canvas is allowed, so it works on non-CORS hosts. Each has its own `className` (own canvas). The colour layer stays at opacity 1 and layerSync's opacity lands on the mask only, so opacity is applied once (OL bakes layer opacity into pixels; two opacity-carrying canvases would square it). The mask draws nothing for a frame the colour layer has not drawn. Uncropped, the colour layer is invisible (no requests) and `layer` draws the plain request. Only cropped layers pay the doubled tile requests. A source's `updateParams` only merges: use `setParams` (stale keys set to undefined) when a param must go away. `pnpm test:e2e e2e/palette-crop.spec.ts` has the pixel check.
- `featureHits.ts` finds vector features under a click for the point popup (via the `uid` layerSync puts on each layer). `symbolStyle` gives outline-only polygons a transparent fill so a click inside them hits. `PointEvent` carries the click `pixel` and view `resolution`.

## Tile priority

The tiles in view load first. What OpenLayers (10.11) does by itself: the queue is ordered by zoom
resolution (finer first), then distance from the view centre (not the cursor); queued tiles the current
frame does not want are dropped; with `preload: 0` (our layers) nothing outside the view is requested,
apart from the target view's tiles during an animation. It never cancels a request already sent.

`tileFocus.ts` adds that. **Every tile factory calls `focusTiles(source, layer, ctx)` after creating its
layer and calls the returned function on dispose** (after detaching load-event listeners).

- Loads that leave the view are aborted (`img.src = ""`, so it works without CORS) and the tile goes
  back to IDLE, so it is requested again when wanted. While the view animates, only target tiles load.
- A cancelled tile fires `tileloaderror`. Loading trackers must check `wasCancelled(tile)` and not count
  it as a failure.
- `hosts.<host>.maxConnections` (app.json) keeps at most that many requests open; the rest are held in
  the app and started nearest-centre first across all layers. Set it only for HTTP/1.1 hosts.
- A layer at opacity 0 gets an infinite `minZoom` (OL would still request its tiles). Pass
  `{ follow }` for a companion layer whose visibility is another layer's.
- Sources OpenLayers reprojects (EPSG:4326 xyz-time) are not cancelled or capped: a ReprojTile would
  be completed with holes.
- The rules (`tilePriority.ts`) are pure and unit tested.

## Repainted sources (gibs-wmts, cmems-wmts, erddap-image)

Replacement services must look like the THREDDS layer they stand in for, so we read their pixels
(`access-control-allow-origin` required) and paint them ourselves: pixel → value → `units.scale/offset` →
palette colour (`repaint.ts`: palettes.json stops in 215 bands, range, linear/log, crop, outside modes).
`sources/repaintedTiles.ts` is the shared XYZ layer; raw pixels are kept per request URL and a style
change only changes the source key, so OpenLayers shows the old tiles until the new ones are painted.
Point values are `serviceValue.ts`; requests and parsers are pure in `services/serviceRequests.ts`.

- **Never scale or colour-manage a picture before decoding it** (`readPixels.ts`, `interpolate: false`).
- **GIBS** colours are inverted with the published colour map (`services/gibsColormap.ts`), so values are
  classes. No GetFeatureInfo. The request never depends on the style.
- **Copernicus** is asked for `cmap:turbo` over the colour range and inverted with its `GetLegend` SVG
  (verified linear in legend step against GetFeatureInfo). Its `cmap:gray` is not linear in sRGB and has
  repeated colours. Out-of-range values clamp to the end colours, so the requested range is one step wider
  on each side (`rampRange`). `logScale` is refused (HTTP 400) for some variables. `vectorStyle:vector`
  gives arrows only.
- **ERDDAP** `.transparentPng` runs exactly from the first selected grid point to the last (no margins), so
  requests are aligned to the grid read from `/info/<id>/index.json`, then remapped to Web Mercator. It
  rounds values down to a grey level, Copernicus to the nearest: `erddapRamp` asks half a step lower.
- Take a tile's `z/x/y` from its URL, never from `tile.getTileCoord()`: only the URL has the column wrapped at the
  date line, and asking for column -1 fails fast enough to trigger a fallback.
- **Not every ERDDAP shares pixels.** `coastwatch.pfeg.noaa.gov` sent no CORS header (checked 2026-12-24),
  and its `NOAA_DHW` redirects to PacIOOS `dhw_5km`; use the PacIOOS address directly.

## Pictures from servers without CORS (erddap-picture)

`sources/erddapPicture.ts` shows an ERDDAP `.transparentPng` in the server's own colours, for hosts that send no
`access-control-allow-origin`. Their pixels and `/info` pages cannot be read, so the layer has no palette controls,
and the grid (`lat`, `lon`, `descending`) stands in config.

- The picture is fitted to Web Mercator by drawing it row by row on a canvas (`mercatorStrips`). Never read that
  canvas: it is tainted. Never set `crossOrigin` either.
- `timeOfDay` must be the time the grids are stamped with: ERDDAP draws the **nearest** time, so noon gives the next
  day of a set stamped 00:00.
- For the same reason a missing day would show another day's data. `coverage.json` lists the days a daily set misses
  (`gaps`); `ChainRun` skips the service on those (`ctx.lacks`) and the layer says it has no data. An hourly set
  has no such list.
- The legend is ours, from `colorBar` (ERDDAP's own is too wide); `stops` were sampled from ERDDAP's legend. A click shows
  ERDDAP's table for the point (`erddapPointUrl`), framed only for hosts with `frame: true`.
- `hideWhite` leaves out the white these palettes give to "nothing here", with an SVG filter on the layer's own
  canvas (`hideWhite.ts`), which works without reading it. Use a palette that starts white.
- Loading and error reports for picture sources are shared in `sources/tileReports.ts`.

## THREDDS servers other than CoastWatch's

- A server in other units than the layer: set `source.units` (from `serviceUnits`). The colour range, crop window and
  value on click are converted, and the legend is drawn here instead of asking the server for one.
- `time.code: "T"` is one file for every date: the request says noon for a daily product, the hour for an hourly one.
- ncWMS 2 servers with stock palettes answer 400 to our palette names. Every name must be mapped in `app.json`
  `hosts.<host>.wmsStyles`; `LIVE=1 node scripts/gen-palette-stops.mjs stock` then samples their colours. A legend image
  from another host with other colours is replaced by our own scale (`legendDiffers`).

## Fallback services

A layer with `fallbacks` in config moves on by itself to the next service that covers the date
(`core/sourceChain.ts`); a layer without them behaves as before.

- `fallback.ts` (`ChainRun`, pure) decides; `layerSync.ts` swaps the handle, keeping uid, opacity,
  visibility and order; `services/activeSources.ts` records which service is drawing. UI code must read
  `ctx.active.cfgFor(cfg, inst)` before branching on `source`, and re-render with `watchesSources()`.
- It moves on when `app.json fallback.failures` tiles fail with none loaded, when everything asked for
  was refused (or a `noData` or error message arrives first), after `fallback.timeoutMs` of silence
  while visible with tiles pending, or when the factory throws. Silence is counted from the last answer
  or new request, and a service that has sent one tile is never timed out (THREDDS draws tiles one
  after another: 20 fresh ones take up to 20 s, the first 4 to 10 s).
- **Every raster factory reports `ctx.health(uid, "request" | "ok" | "fail")`** and calls
  `ctx.clearStatus(uid)` once nothing is pending (that stops the clock). Never report a tile for which
  `wasCancelled(tile)` is true as "fail".
- A handle sees a wrapped context: reports from a replaced handle are dropped, and its `noData` message
  reaches the user only when the whole chain has failed. Then the layer is drawn from its own source
  again, so it can recover.
- A new date or time starts at the layer's own source; a palette, range, crop or opacity change does
  not. The layer's own source comes first: it is skipped only for a date it already failed on, for dates
  after two it refused (files appear in date order), or altogether once it left two dates unanswered.
  Then the run starts at the service that last worked, until 5 minutes have passed, the layer is added
  again, or the own source answers (memory is per layer id, per session).
