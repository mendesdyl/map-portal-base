# src/map: OpenLayers

- The view's projection comes from `viewProjection` (`projection.ts`); never write a code like EPSG:3857 where it
  belongs. `createMap` wires view ⇄ store (`moveend` → `setView`; store → `view.animate`).
- **Layer families are factories by `source.type`** (types in `registry.ts`). A built-in family is a
  `sources/<family>.ts` that exports its factory, listed in `src/features/standardSources.ts` with its
  traits, legend, availability check and identify provider. A portal's own family is a feature of that
  portal, through the same `PortalApi.source`. Never branch on a layer id.
- What belongs to one map (point query, my data) is kept on the map with `perMap.ts`, never in a module.
- **Clicks**: `identify.ts` has the provider types and `ask()`. Return `none` only when the source really
  answered that nothing is here; throw, or return `failed`, for everything else. An HTTP 200 with an error
  in it is a failure too (`arcgisQuery.ts`). `ask()` ends a service that stays silent, and `providersFor()` one that breaks on `applies`.
- **A factory that draws features from data it loads gives `dataAt`** (`layerData.ts`: `load(area?)`, then `done()` once the features are in the
  source, or `failed(why)`; `failed` too when only a part came, and `unknown()` when it only links to what was not read).
  `drawnFeatures` in `featureHits.ts` asks it wherever nothing is drawn and waits; `none` is only said once the data for the
  place is there. The user's own service layers do the same (`userData.ts`). A handle without `dataAt` gives `unknown`
  there, and the popup leaves the layer out: nobody knows. So do pictures, also one that took over.
- **Features that are asked for one area at a time come through `areaLoads.ts`**, never through a loader of their own: OpenLayers asks again
  on every frame for what failed. It asks again after 1, 2, 4 and 8 s, then says that the layer failed, with "Try again". An answer that
  cannot get better (HTTP 4xx but 408 and 429) is not asked for again. `ctx.turns` (`services/turns.ts`) is the portal's account per server:
  repeats are at least 1 s apart, whichever layer they are for, and `Retry-After` holds for all of them. Only a map that draws the layer
  asks, so a hidden layer asks for nothing. Where only a part came, it asks again closer in.
- **A file or a list is read with `fetchWithin()`** (`services/request.ts`): it may take long while something keeps coming, and it failed when
  nothing came for `fallback.timeoutMs`. "Loading…" would stay for ever otherwise. That a file is missing is only said when the server said so.
- **A reader of what a service sends** throws when it cannot read it, so that only a true empty answer is empty: `readList()`,
  `checkGeoJson()` and `reportedError()` in `services/errorReport.ts`. A new reader gets a row in `features/badAnswers.test.ts`,
  with the good files that it has to take as well.
- `layerSync.ts` owns create / update / reorder / dispose. Factories only build the OL layer and
  implement `update(inst, when)` for style and time changes. Opacity, visibility and z-index are
  applied by layerSync for every layer.
- `when` is what the layer shows, already fitted to the lengths its source takes and to its pin (`time/layerWindow.ts`).
  Use it as it is. `update` is not called for a change of the window that the layer does not show.
- `layerSync.ts` is the only one that works that window out. It keeps it with the clock of that moment (`Entry.at`), uses the same clock for the
  other services in the chain, and records both in `ctx.active` (`drew`) after the status, so that nobody takes an old "ok" for
  the new window. The clock moves on only when something else is asked of the layer.
- `crossOrigin`: use `isCorsHost(app, url)` from `core/config`. Never hard-code `"anonymous"`: tiles from a
  host that sends no CORS header do not load with it.
- Report loading through `ctx.status` (`busy` on start, clear or `info` when done, `error` on
  failure), keyed by `inst.uid`.
- OL's `Map` defaults interactions to `onFocusOnly`; we pass `defaultInteractions({ onFocusOnly: false })`
  so the first drag works. Keep it that way.
- Heavy parsers stay out of the entry bundle: `sources/vectorParse.ts` (KML/KMZ via fflate, GeoJSON) is loaded with `await import()` inside the loaders. `snapshot-vector` and `snapshot-points` availability reads `snapshots/index.json` once (cached by the client); it never sends HEAD requests.
- **Crop** (`inst.crop`, URL `c=lo,hi`) and "outside the range" exist only for sources we repaint (trait `repainted`, read with `isRepainted` in `ui/registry.ts`). Values outside the window are painted transparent, and the colours stay those of the full range. `e2e/palette-crop.spec.ts` has the pixel check.
- `featureHits.ts` finds vector features under a click for the point popup (via the `uid` layerSync puts on each layer), and in the layer's source when the map has not drawn them yet. A layer outside its zoom range is not asked. `symbolStyle` gives outline-only polygons a transparent fill so a click inside them hits. `PointEvent` carries the click `pixel` and view `resolution`.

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

## Repainted sources (gibs-wmts)

A layer must look the same whichever service draws it, and its palette must be the user's choice, so we read the
service's pixels (`access-control-allow-origin` required) and paint them ourselves: pixel → value → `units.scale/offset` →
palette colour (`repaint.ts`: palettes.json stops in 215 bands, range, linear/log, crop, outside modes).
`sources/repaintedTiles.ts` is the shared XYZ layer; raw pixels are kept per request URL and a style
change only changes the source key, so OpenLayers shows the old tiles until the new ones are painted.
Point values are `serviceValue.ts`; requests and parsers are pure in `services/serviceRequests.ts`.

- **Never scale or colour-manage a picture before decoding it** (`readPixels.ts`, `interpolate: false`).
- **GIBS** colours are inverted with the published colour map (`services/gibsColormap.ts`), so values are
  classes. No GetFeatureInfo. The request never depends on the style. Each portal has its own colour maps, made in
  `standardSources`; a picture asked for with a key stays with its layer.
- Take a tile's `z/x/y` from its URL, never from `tile.getTileCoord()`: only the URL has the column wrapped at the
  date line, and asking for column -1 fails fast enough to trigger a fallback.
- A second service of this kind is a new source file that gives `repaintedLayer()` its request and a decoder from
  pixel to value, brought with the trait `repainted: true`.

## Fallback services

A layer with `fallbacks` in config moves on by itself to the next service that covers the window
(`core/sourceChain.ts`); a layer without them behaves as before.

- `fallback.ts` (`ChainRun`, pure) decides; `layerSync.ts` swaps the handle, keeping uid, opacity,
  visibility and order; `services/activeSources.ts` records which service is drawing. UI code must read
  `ctx.active.cfgFor(cfg, inst)` before branching on `source`, and re-render with `watchesSources()`.
- It moves on when `app.json fallback.failures` tiles fail with none loaded (the tiles still on their way get
  `HEAR_OUT_MS` first: imagery with gaps refuses some tiles too, and those answers can arrive first), when everything asked for
  was refused (or a `noData` or error message arrives first), after `fallback.timeoutMs` of silence
  while visible with tiles pending, or when the factory throws. Silence is counted from the last answer
  or new request, and a service that has sent one tile is never timed out (some servers draw tiles one
  after another, and a full view can take 20 s).
- **Every raster factory reports `ctx.health(uid, "request" | "ok" | "fail")`** and calls
  `ctx.clearStatus(uid)` once nothing is pending (that stops the clock). Never report a tile for which
  `wasCancelled(tile)` is true as "fail".
- A handle sees a wrapped context: reports from a replaced handle are dropped, and its `noData` message
  reaches the user only when the whole chain has failed. Then the layer is drawn from its own source
  again, so it can recover.
- When the whole chain fails, only the layer's own source can have said "no data", and only if none of its requests
  failed and it was not silent. Otherwise the layer says that it could not load.
- Each service gets the window that it can show itself. A new one starts at the layer's own source; a palette, range, crop or opacity change does
  not. The layer's own source comes first: it is skipped only for a window it already failed on (the same days and
  length), for windows that start after two it refused (files appear in date order), or altogether once it left two unanswered.
  Then the run starts at the service that last worked, until 5 minutes have passed, the layer is added
  again, or the own source answers (memory is per layer id, per session).
