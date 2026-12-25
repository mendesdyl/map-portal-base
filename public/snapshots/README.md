# Data files shipped with the site

Files here are for what a browser cannot fetch itself (the source sends no CORS headers) or should not ask for on
every visit (date ranges). The demo's files are written by hand. A site that needs fresh ones adds its own job that
writes them. Formats: `src/services/snapshots.ts`, `src/services/coverage.ts`, `src/services/latestDates.ts`. Every
reader copes with a missing or old file.

| File                                  | Content                                                                                                             |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `index.json`                          | Which files exist (`ok`), read once to mark a layer unavailable before it is switched on                             |
| `latest.json`                         | `layers[id] = { latest, latestTime?, start?, startTime? }`: first and newest date with data                          |
| `coverage.json`                       | `down[id]`: layers whose own source has nothing to show; `sources[key]`: first and last day of the other services (`key`: `src/core/sourceKey.ts`) |
| `slots.json`                          | `layers[id] = { step, days[YYYY-MM-DD] = "HHmm,HHmm" }`: the times of day a sub-daily layer has                      |
| `antennas.geojson`, `summits.json`    | The demo's `snapshot-vector` and `snapshot-points` layers                                                            |
