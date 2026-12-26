# Contributing

Thanks for helping. This is a static, provider-neutral map portal that other sites are built from
(Vite, TypeScript, OpenLayers, Lit). For how the code fits together, read [ARCHITECTURE.md](ARCHITECTURE.md) first.

## Set up

You need Node 24 or newer, and pnpm: `npm install --global pnpm`, or write `npx pnpm@12` where a command says `pnpm`. Either way the version
in the `packageManager` field of `package.json` is used.

```
pnpm install
pnpm dev          # local dev server
```

## Checks

```
pnpm check        # format:check + typecheck + lint + unit tests (Vitest)
pnpm test:e2e     # Playwright against the production build (desktop, phone and the look, with axe)
pnpm validate:config
pnpm format       # fix formatting
pnpm package      # the package that portals install, to release/
pnpm release:dry  # every step of a release but publishing
```

`pnpm check` and `pnpm test:e2e` must pass before you open a pull request. Install the browser once with
`pnpm exec playwright install chromium`. The e2e tests need no network: map services are answered from fixtures.
`LIVE=1 pnpm test` also runs the few tests that ask a real service.

## The rules, in plain words

1. **Layers are config, not code.** Every layer, legend, palette, default and tree entry comes from JSON in
   `public/config/`, checked against `schemas/`. Code switches on a layer's `source.type`, never on its id.
2. **Be careful with CORS.** Only set `crossOrigin` on an image source whose host is marked `cors: true` in
   `public/config/app.json` (`hosts`). Setting it on any other host breaks the layer. Add a host as CORS-enabled
   only after you have seen an `Access-Control-Allow-Origin` header from it.
3. **No backend, and no provider in the code.** If a feature needs a server that browsers may not read, use a file
   under `public/snapshots/`, and keep the feature working in a reduced form without it. Names of data providers belong in
   config, never in `src/` (`scripts/boundary.test.mjs` checks).
4. **The URL is the state.** View, layers, styles and dates go through `src/url/`. A new layer in config is
   addressable by URL with no code change.
5. **Accessibility is a feature.** Everything is keyboard operable, has a visible focus ring and an accessible
   name, and meets WCAG 2.1 AA contrast. New panels get an axe scan in their e2e test.

Several folders have their own `CLAUDE.md` with the detail: [src/map](src/map/CLAUDE.md),
[src/ui](src/ui/CLAUDE.md), [src/time](src/time/CLAUDE.md), [src/url](src/url/CLAUDE.md),
[public/config](public/config/CLAUDE.md), [scripts](scripts/CLAUDE.md) and [e2e](e2e/CLAUDE.md). Read the one for
the folder you are changing.

## Adding a layer

1. Add an entry to a file in `public/config/layers/` and list its id in `public/config/layertree.json`.
2. Run `pnpm validate:config`. It checks schemas and cross-file rules (unique ids, tree ids exist, palettes exist).
3. Only a brand new `source.type` needs code: a factory in `src/map/sources/`.

## Workflow

- Changes reach `main` by pull request only, and only when the CI job `check` is green, which it is when every other job succeeded.
- Work on a branch (`feat/legend-units`, `fix/date-clamp`), keep commits small (one logical change each) and write
  them as [Conventional Commits](https://www.conventionalcommits.org/) (`feat(time): ...`, `fix(url): ...`,
  `test(map): ...`, `docs: ...`). Commits must be signed.
- Every feature gets a unit test next to the code (`foo.ts` and `foo.test.ts`) and, if visible, an e2e assertion.
- Portals install the base as a package. A commit that breaks something [public](ARCHITECTURE.md#the-package) has a `!` after its type and a footer
  `BREAKING CHANGE: <what a portal has to do>`, which the release notes repeat.
- Releases are GitHub releases tagged `vX.Y.Z`, made by a workflow when the tag is pushed ([how](ARCHITECTURE.md#releasing)). The site root serves the latest release and `/next/` previews `main`.

## Licence

Apache-2.0 (see [LICENSE](LICENSE) and [NOTICE](NOTICE)). By contributing you agree your work is released under it.
