import js from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["dist", "lib", "coverage", "playwright-report", "test-results", "public", ".claude"] },
  js.configs.recommended,
  ...tseslint.configs.strict,
  {
    languageOptions: {
      globals: {
        window: "readonly",
        document: "readonly",
        console: "readonly",
        process: "readonly",
        URL: "readonly",
        fetch: "readonly",
      },
    },
    rules: {
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
      // Layer rules: pure modules must stay free of OL, Lit and the DOM.
      "no-restricted-imports": "off",
    },
  },
  {
    // Node scripts are plain JS that reshape untyped JSON.
    files: ["scripts/**/*.mjs"],
    languageOptions: {
      globals: {
        process: "readonly",
        console: "readonly",
        URL: "readonly",
        URLSearchParams: "readonly",
        AbortSignal: "readonly",
        fetch: "readonly",
        setTimeout: "readonly",
        structuredClone: "readonly",
        Buffer: "readonly",
        Response: "readonly",
      },
    },
    rules: { "@typescript-eslint/no-dynamic-delete": "off" },
  },
  {
    // Tests may assert presence with `!`; a wrong assumption fails the test anyway.
    files: ["**/*.test.ts", "e2e/**"],
    rules: {
      "@typescript-eslint/no-non-null-assertion": "off",
      // It gives a promise: without `await` a property that fails lets its test pass.
      "no-restricted-syntax": [
        "error",
        {
          selector:
            "ExpressionStatement > CallExpression[callee.object.name='fc'][callee.property.name='assert']",
          message: "Write `await fc.assert(...)`.",
        },
      ],
    },
  },
  {
    // What a layer shows depends on the clock, so only the map works it out; everything else reads it.
    files: ["src/ui/**", "src/features/**"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["**/time/layerWindow"],
              message: "Ask ctx.active.shown(cfg, inst, state): the window that the map drew.",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["src/core/**", "src/time/**", "src/url/**"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["ol", "ol/*", "lit", "lit/*", "../map/*", "../ui/*"],
              message: "core/time/url must stay pure (no OL, Lit or DOM).",
            },
          ],
        },
      ],
    },
  },
);
