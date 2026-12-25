# scripts: Node tooling (plain ESM JS, run with `node`)

| Script                | What                                                | When                       |
| --------------------- | --------------------------------------------------- | -------------------------- |
| `validate-config.mjs` | JSON Schema + cross-file checks for `public/config` | `pnpm build` and CI run it |

Rules:

- Each exported helper gets a unit test (`*.test.mjs`, picked up by Vitest).
- A script that calls a live service sends a generic User-Agent with no personal details.
