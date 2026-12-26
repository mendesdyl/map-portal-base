import { mapPortal } from "map-portal-base/vite";
import { defineConfig } from "vitest/config";

// BASE_PATH is for a site that does not live at the root of its host, like "/my-portal/".
export default defineConfig({
  base: process.env.BASE_PATH ?? "/",
  plugins: [mapPortal()],
  test: { include: ["src/**/*.test.ts"] },
});
