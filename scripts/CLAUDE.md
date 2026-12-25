# scripts: Node tooling (plain ESM JS, run with `node`)

| Script                | What                                                | When                       |
| --------------------- | --------------------------------------------------- | -------------------------- |
| `validate-config.mjs` | JSON Schema + cross-file checks for `public/config` | `pnpm build` and CI run it |

Rules:

- Each exported helper gets a unit test (`*.test.mjs`, picked up by Vitest).
- A script that calls a live service sends a generic User-Agent with no personal details.
- `validate-config.mjs --config <folder>` checks another config folder; `--source <schema file>` (repeatable) adds the source type that a feature
  brings. That schema names the type in `properties.type.const`, and says `"x-repainted": true` when the portal paints the pixels itself, so its
  host must allow CORS. `--reader <name>` (repeatable) names a live reader that a feature brings, so a wrong `popup.live.parser` is an error.
  The `validate:config` script in `package.json` has the demo's own.
- `boundary.test.mjs` is not a tool but a rule: no data provider's name in the code; `core`, `time` and `url` without OpenLayers, Lit or
  the DOM; imports in one direction, types included; the demo on `src/index.ts` alone; no `register*` exports, no lookups in `document`, and no
  module-level state. Add a provider's name to its list rather than an exception for a file. `SHARED` lists the module-level caches and counters
  that every portal may share: a new one needs a comment in the code that says why it holds nothing of one portal.
