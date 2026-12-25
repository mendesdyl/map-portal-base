# Map Portal Base

A static map portal for dated satellite imagery and map layers. Everything a site shows (layers, palettes, basemaps, text) is JSON; the code names no data provider. It has no backend: build it and serve the files.

This repository is a starting point for other map sites. The configuration in it is a small demo of public NASA GIBS and Esri layers.

This is not an official product of NOAA, NASA or Esri. It is not affiliated with or endorsed by any of them.

## What it does

- Layers in groups with search, a layer description, and a legend; order, opacity, study copies pinned to a date or a range.
- A date bar with a day strip, windows of 1 to 31 days or 10 minutes to 24 hours, and hours and minutes for layers that have them.
- A palette editor: palette, range, linear or logarithmic scale, colours outside the range, crop.
- Values and features on click, with several features on pages.
- Fallback services: a layer moves on to its next service when its own does not answer.
- Notices when a layer has no data for a date, with a jump to the last day that has some.
- My data: draw, or add KML, GeoJSON, CSV and ArcGIS layers, kept in the browser.
- A download cart, a guided tour, site notices, and a link that restores the whole view.
- Keyboard use throughout, and WCAG 2.1 AA contrast in light and dark.

## Development

You need Node 24 or newer; pnpm is pinned in `package.json`.

```sh
corepack enable
pnpm install
pnpm dev        # local dev server
pnpm check      # format, types, lint, unit tests
pnpm test:e2e   # browser tests on the production build, no network needed
pnpm build      # validate config, type-check, build to dist/
```

## Making it your own

1. `public/config/app.json`: title, description, contact, first view, basemaps, the hosts your data comes from.
2. `public/config/layers/*.json` and `layertree.json`: your layers and their groups.
3. `public/config/services.json`: who serves them.
4. `pnpm validate:config`.

The formats are described in [`public/config/CLAUDE.md`](public/config/CLAUDE.md). [`ARCHITECTURE.md`](ARCHITECTURE.md) explains the code, [`CONTRIBUTING.md`](CONTRIBUTING.md) the way of working.

## Data

Maps and data are not part of this project and have their own terms. Each layer's credit is shown on the map and in its description. If a service needs a key, the portal asks each visitor for their own and keeps it in their browser only; no service in the demo needs one.

## Licence

Apache-2.0: see [`LICENSE`](LICENSE) and [`NOTICE`](NOTICE). Derived from the CoastWatch Data Portal project.
