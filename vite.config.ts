import { readFileSync } from "node:fs";
import { defineConfig } from "vitest/config";
import {
  analyticsEnabled,
  gtmPlugin,
  noindexPlugin,
  pageTextPlugin,
  readVersion,
  resolveChannel,
  resolveCommit,
} from "./build/gtm.ts";

// BASE_PATH is set by the GitHub Pages workflow ("/<repo>/" for the release, "/<repo>/next/" for the preview);
// local dev serves from "/". APP_CHANNEL is "release" | "next" (set by the workflow); anything else is "dev".
const channel = resolveChannel(process.env.APP_CHANNEL);
const app = JSON.parse(readFileSync("public/config/app.json", "utf8")) as {
  title: string;
  description?: string;
  analytics?: { gtmId: string | null };
};

export default defineConfig({
  base: process.env.BASE_PATH ?? "/",
  define: {
    __APP_VERSION__: JSON.stringify(readVersion()),
    __APP_COMMIT__: JSON.stringify(resolveCommit(process.env)),
    __APP_CHANNEL__: JSON.stringify(channel),
  },
  plugins: [
    pageTextPlugin(app),
    gtmPlugin({ gtmId: app.analytics?.gtmId ?? null, enabled: analyticsEnabled(channel, process.env) }),
    noindexPlugin(channel === "next"),
  ],
  build: {
    target: "es2022",
    sourcemap: true,
    chunkSizeWarningLimit: 600,
    rollupOptions: {
      // Pages for the browser tests only. A published build never has them.
      input: process.env.E2E_PAGES
        ? ["index.html", "e2e/pages/two-portals.html", "e2e/pages/look.html"]
        : ["index.html"],
      output: {
        // OpenLayers and Lit change far less often than the app, so each gets its own file and
        // stays in the browser cache across releases.
        manualChunks(id: string) {
          // KML reading is only needed once a KML layer or file is read: leave it to the chunk of
          // the dynamic import (map/sources/vectorParse.ts) instead of the shared OpenLayers file.
          if (/\/node_modules\/ol\/(format\/(KML|XMLFeature)|xml)\.js$/.test(id)) return undefined;
          if (/\/node_modules\/(ol|rbush|quickselect|pbf)\//.test(id)) return "ol";
          if (/\/node_modules\/(lit|lit-html|lit-element|@lit)\//.test(id)) return "lit";
          return undefined;
        },
      },
    },
  },
  test: {
    include: ["src/**/*.test.ts", "demo/**/*.test.ts", "scripts/**/*.test.mjs", "build/**/*.test.ts"],
    environment: "node",
  },
});
