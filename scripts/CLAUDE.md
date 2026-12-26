# scripts: Node tooling (plain ESM JS, run with `node`)

| Script                    | What                                                                              | When                                 |
| ------------------------- | --------------------------------------------------------------------------------- | ------------------------------------ |
| `validate-config.mjs`     | JSON Schema + cross-file checks for a config folder, as a library                 | behind the next one                  |
| `check-config.mjs`        | the command for it: `pnpm validate:config`; `map-portal-check-config` in a portal | `pnpm build` and CI run it           |
| `package/build.mjs`       | the modules, types, styles and notices of the package, into `lib/`                | `pnpm package`                       |
| `package/check.mjs`       | what may be in the packed file, and its budget                                    | CI and `pnpm release:dry`            |
| `package/try-starter.mjs` | installs the packed file in a clean copy of the starter and runs its checks       | CI and `pnpm release:dry`            |
| `release.mjs`             | the steps of a release: verify, assets, dry-run                                   | `release.yml` and `pnpm release:dry` |

Rules:

- Each exported helper gets a unit test (`*.test.mjs`, picked up by Vitest).
- A script that calls a live service sends a generic User-Agent with no personal details.
- `check-config.mjs --config <folder>` checks another config folder; `--source <schema file>` (repeatable) adds the source type that a feature
  brings. That schema names the type in `properties.type.const`, and says `"x-repainted": true` when the portal paints the pixels itself, so its
  host must allow CORS. `--reader <name>` (repeatable) names a live reader that a feature brings, so a wrong `popup.live.parser` is an error.
  The `validate:config` script in `package.json` has the demo's own. `--layer` and `--app <schema file>` add a portal's own fields to every layer and
  to `app.json`; one that the base has cannot be replaced. `--schema <schema file>` is for a config file of the portal's own.
- `check-config.mjs` ships in the package: what it imports must be in `files` and in `dependencies`. A module that is also a command asks `isMain()`
  (`package/main.mjs`): a package manager starts it through a link, and comparing `import.meta.url` with `argv` would then do nothing, silently.
- `ci.test.mjs` runs the deciding step of the CI job `check` for jobs that failed, were cancelled or were skipped.
- `boundary.test.mjs` is not a tool but a rule: no data provider's name in the code; `core`, `time` and `url` without OpenLayers, Lit or
  the DOM; imports in one direction, types included; the demo on `src/index.ts` alone; no `register*` exports, no lookups in `document`, and no
  module-level state. Add a provider's name to its list rather than an exception for a file. `SHARED` lists the module-level caches and counters
  that every portal may share: a new one needs a comment in the code that says why it holds nothing of one portal.
