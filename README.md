# Map Portal Base

A static map portal for dated satellite imagery and map layers. Everything a site shows (layers, palettes, basemaps, text) is JSON; the code names no data provider. It has no backend: build it and serve the files.

Other map sites are built on it: they install it as a package and add their own config, colours and features. The configuration in this repository is a small demo of public NASA GIBS and Esri layers.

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

## Start a portal of your own

You need Node 24 or newer, and nothing else: `npx`, which comes with it, fetches pnpm and asks before it does so the first time. The starter is a small
portal in a folder of its own, which installs this base as a package:

```sh
curl -fL https://github.com/mendesdyl/map-portal-base/releases/latest/download/map-portal-starter.tgz | tar xz
cd my-portal
npx pnpm@12 install
npx pnpm@12 dev
```

Its [README](templates/starter/README.md) says what to change to make it yours, and how to update the base later. What you may import from
the base, and what a new version may change, is in [ARCHITECTURE.md](ARCHITECTURE.md#the-package).

Without a release, or to try a change of the base, make the package yourself:

```sh
git clone https://github.com/mendesdyl/map-portal-base.git
cd map-portal-base
npx pnpm@12 install
npx pnpm@12 package
cp -R templates/starter ../my-portal
cd ../my-portal
npx pnpm@12 add ../map-portal-base/release/map-portal-base-*.tgz
npx pnpm@12 dev
```

## Work on the base

Install pnpm once with `npm install --global pnpm`, or write `npx pnpm@12` where it says `pnpm`. Either way the version that `package.json` names is used.

```sh
pnpm install
pnpm dev        # the demo on a local dev server
pnpm check      # format, types, lint, unit tests
pnpm test:e2e   # browser tests on the production build, no network needed
pnpm build      # validate config, type-check, build the demo to dist/
pnpm package    # the package for portals, to release/
```

[`ARCHITECTURE.md`](ARCHITECTURE.md) explains the code, [`CONTRIBUTING.md`](CONTRIBUTING.md) the way of working, and
[`public/config/CLAUDE.md`](public/config/CLAUDE.md) the config files.

## Data

Maps and data are not part of this project and have their own terms. Each layer's credit is shown on the map and in its description. If a service needs a key, the portal asks each visitor for their own and keeps it in their browser only; no service in the demo needs one.

## Licence

Apache-2.0: see [`LICENSE`](LICENSE) and [`NOTICE`](NOTICE). Derived from the CoastWatch Data Portal project.
