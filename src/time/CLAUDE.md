# src/time: dates in URLs (pure)

- `calendar.ts`: `parts(date, time)` gives the zero-padded parts of a UTC date and time (`YYYY`, `MM`, `DD`, `JJJ` = day of
  year, `hh`, `mm`), `millis(date, hour)` the epoch milliseconds for services that want them.
- `template.ts`: `fillTimeTokens()` fills `{YYYY} {MM} {DD} {YYYYMMDD} {DOY} {HH} {mm}` in a tile or image URL;
  `fillTileTokens()` fills `{z} {x} {y} {-y}`; `gridResolutions()` and `snapTime()` help with grids and slots.
- `datedUrl.ts`: the addresses of dated files (KML): one per date, `todayUrl` for today, cache-busted on load.
- All maths is UTC calendar arithmetic; never use local-time `Date` getters here.

A layer's `time` in config is `{ step, lagMinutes? }`. The dates are in its URL; there are no per-provider rules in code. A
service whose file names cannot be written with these tokens needs a new token here, or its own source type.

## Sub-daily layers

- All times are UTC and never later than now. The date bar steps at the finest step of the active layers (`finestStep`), snapped
  to that grid; the URL has `d=YYYY-MM-DDTHH:mmZ`.
- `lagMinutes` is how late a slot may arrive: use at least the age of the newest slot you see. The default time is the
  layer's `latestTime` in `latest.json`, or now minus `lagMinutes`, so that a fresh load does not ask for a tile that is not there yet.
- An hourly layer snaps 12:07 to 12:00 before its URL is made (`slotFor`).
- `src/map/sources/subDaily.test.ts` lists every sub-daily layer in config and fails if the list and config drift apart.
