# src/time: windows of time (pure)

- `window.ts`: everything one can do with a `When` (type in `core/types.ts`): make (`dayWindow`, `minuteWindow`), keep in range
  (`clampWindow`), move (`shiftWindow`, `moveEnd`), give another length (`resizeWindow`, the end stays), ask (`startOf`, `endDay`,
  `daysOf`, `hasDay`, `hasInstant`, `sameWhen`), turn days into minutes and back, and say it (`whenText`, `lengthText`).
- `layerWindow.ts`: what one layer shows of a window. Only the map works that out, once, when it draws the layer; "the latest day" depends
  on the clock, so later it can be another window. Everything else asks `ctx.active.shown(cfg, inst, state)`, and never reads `state.when` to
  decide what a layer shows. A function that needs the clock for something else about the layer (the dates of its services, its
  downloads) gets `ctx.active.clock(uid)`, the clock of the drawing; none has a default for it. A lint rule keeps `layerWindow` out of `src/ui`
  and `src/features`.
- `template.ts`: `fillTimeTokens()` and `fillTileTokens()` (`{z} {x} {y} {-y}`); `gridResolutions()` helps with grids.
- `datedUrl.ts`: the addresses of dated files (KML): one per window, `todayUrl` for today, cache-busted on load.
- `calendar.ts`: `parts(date, time)` gives the zero-padded parts of a UTC date and time, `windowMillis(when)` the epoch milliseconds for
  services that want them: one moment, or "start,end".
- All maths is UTC calendar arithmetic; never use local-time `Date` getters here. `latestDate()` in `core/dates.ts` is the one
  exception: the latest day on offer is not after the user's own day.
- The rules are property tests (fast-check) in `*.test.ts` and `url/roundTrip.test.ts`. `fc.assert` returns a promise: without
  `await` the test itself passes whatever happens, and a property that fails only shows as an unhandled rejection of the run. A lint
  rule finds the plain statement `fc.assert(...)`, not `void fc.assert(...)`, another name for `fc`, or a promise that is kept and forgotten.

## A window

- **Days** are whole UTC days, 1 to 31; `end` is the last one. **Minutes** are the 10 to 1440 minutes up to and including `end`. So the
  last 24 hours are 1440 minutes that end now, which touch two UTC days.
- The shortest window of minutes, 10, is a **slot**: one moment, its end.
- No window ends in the future. Changing the length keeps the end.
- Days asked for as minutes: the last 1440 of them, up to 23:59, or up to now on the latest day. Minutes asked for as days: every day
  that they touch.

## Tokens in addresses

| Token                                               | Is                                                                                         |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `{YYYY} {MM} {DD} {YYYYMMDD} {DOY} {JJJ} {HH} {mm}` | the **end** of the window. Day of the year is `{DOY}` or `{JJJ}`; a day has the time 00:00 |
| `{start:YYYY}`, `{start:HH}`, ...                   | the same, of its start: 00:00 on the first day, or `minutes` before the end                |
| `{end:YYYY}`, `{end:HH}`, ...                       | the same as without `end:`                                                                 |
| `{start}` `{end}`                                   | in ISO 8601: `2026-12-06`, or `2026-12-11T18:30Z` for a window of minutes                  |
| `{days}` `{minutes}`                                | the length. A window of minutes is 1 day at most; a day is 1440 minutes                    |

`pnpm validate:config` refuses any other token in the address of a built-in source type, a basemap or a download. A new token goes into
`DATE_TOKENS` or `WINDOW_TOKENS` here and in `scripts/validate-config.mjs`; a test compares the two.

## A layer's `time` in config

`{ step, lagMinutes?, window? }`. There are no per-provider rules in code. A service whose file names cannot be written with these tokens
needs a new token here, or its own source type.

- Without `window` the layer shows the day at the end, or with a step shorter than a day the slot at the end.
- `window: { day?: { min, max }, minute?: { min, max } }`: the lengths it takes. `minute` goes with a step shorter than a day.
- `layerWindow()` gives the nearest length when the one asked for is not among them. `showsAll()` says whether something is left out then, also
  for a layer without `window`. `services/windowNotices.ts` tells the user: the layer's card and the legend name the window it shows, and
  for layers with a `window` one message offers the length that fits. A layer of minutes only shows all of a day once that day is over: of
  today it shows the last 24 hours, which began yesterday, and says so.

## Sub-daily layers

- All times are UTC and never later than now. The date bar steps at the finest step of the active layers (`finestStep`), snapped
  to that grid; the URL has `d=YYYY-MM-DDTHH:mmZ`.
- `lagMinutes` is how late a slot may arrive: use at least the age of the newest slot you see. The default time is the
  layer's `latestTime` in `latest.json`, or now minus `lagMinutes`, so that a fresh load does not ask for a tile that is not there yet.
- An hourly layer snaps 12:07 to 12:00 before its URL is made (`layerWindow`). One that takes a window gets the minutes as they are.
- `src/map/sources/subDaily.test.ts` lists every sub-daily layer in config and fails if the list and config drift apart.
