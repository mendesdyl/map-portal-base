# My portal

A map portal built on [Map Portal Base](https://github.com/mendesdyl/map-portal-base). You need Node 24 or newer.

```sh
npx pnpm@12 install
npx pnpm@12 dev     # the portal on a local address, which it prints
```

`npx` comes with Node; it fetches pnpm, and asks before it does so the first time. The commands below are shorter with pnpm installed
(`npm install --global pnpm`). Without it, write `npx pnpm@12` where they say `pnpm`.

It shows a satellite picture of the day from NASA GIBS and a few made-up weather stations. Click a station to read its value.

## Make it yours

| To change                      | Edit                                                                                                        |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------- |
| title, texts, contact, colours | `public/config/app.json` (colours: `ui.look`)                                                               |
| layers and their groups        | `public/config/layers/*.json` and `public/config/layertree.json`                                            |
| what the portal can do         | `src/main.ts` has the list of features. `src/stations.ts` is one: a kind of layer with an answer to a click |

Everything that a visitor reads about your site and its layers is in the config, not in the code. An editor that knows JSON Schema helps
you fill it in, and `pnpm check:config` finds mistakes. The base describes
[the config files](https://github.com/mendesdyl/map-portal-base/blob/main/public/config/CLAUDE.md) and
[how to write a feature](https://github.com/mendesdyl/map-portal-base/blob/main/ARCHITECTURE.md#one-portal-its-features-and-its-state).

A new kind of layer needs a schema for its `source`, like `schemas/stations.source.schema.json`; name it in the script `check:config`.

## Check it

```sh
pnpm check                              # config, types, unit tests
pnpm exec playwright install chromium   # once, and after an update of Playwright
pnpm test:e2e                           # the portal in a browser, desktop and phone; no network needed
pnpm build                              # the site, in dist/
```

`dist/` is plain files for any web server. For a site that is not at the root of its host: `BASE_PATH=/my-portal/ pnpm build`.

## Update the base

Each [release](https://github.com/mendesdyl/map-portal-base/releases) has the command to copy, `pnpm add <address>`. Until 1.0 a new
minor version (0.3 to 0.4) may break something: its notes then say how to move. Read those of every version in between, update, and run the
checks. Commit `package.json` and `pnpm-lock.yaml`: the lockfile holds the hash of the file, and refuses any other.

To try a change of the base before it is released, take it from its source: `BASE_SRC=../map-portal-base pnpm dev`. That is for trying:
a site built that way does not list the licence of the base.

## Licence

The starter is under the Apache License 2.0, like the base: see `LICENSE`. `pnpm build` writes the licence texts of everything that is inside
your site to `dist/licenses.md`. They ask to be handed out with it, so publish that file too.
