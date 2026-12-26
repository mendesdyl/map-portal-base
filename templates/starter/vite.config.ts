import { mapPortal } from "map-portal-base/vite";
import { defineConfig } from "vitest/config";

// BASE_PATH is for a site that does not live at the root of its host, like "/my-portal/".
export default defineConfig({
  base: process.env.BASE_PATH ?? "/",
  plugins: [mapPortal()],
  // The licences of what is inside the site ask for their texts to come along: https://your.site/licenses.md
  build: { license: { fileName: "licenses.md" } },
  test: { include: ["src/**/*.test.ts"] },
});
