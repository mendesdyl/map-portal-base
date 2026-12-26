import { defineConfig, devices } from "@playwright/test";

// e2e runs against the production build so it tests what Pages will serve.
// E2E_PORT lets several worktrees run their suites at the same time.
const port = Number(process.env.E2E_PORT ?? 4173);

const PICTURES = "visual/shots.spec.ts";

export default defineConfig({
  testDir: "e2e",
  timeout: 30_000,
  retries: process.env.CI ? 1 : 0,
  snapshotPathTemplate: "e2e/visual/shots/{arg}{ext}",
  // A picture that is missing fails: written on the first try, it would pass on the second.
  updateSnapshots: "none",
  // Two machines may round a colour differently, by one or two steps of 255. Once a pixel on the edge of a round corner
  // was 5 apart, so ten pixels may differ by more. One other digit in a small text is about 40.
  expect: { toHaveScreenshot: { threshold: 0.01, maxDiffPixels: 10, animations: "disabled" } },
  use: {
    baseURL: `http://localhost:${port}`,
    trace: "retain-on-failure",
    // The first-visit tour prompt is marked as seen, so it never shows in a test that does not ask
    // for it. A test opts in with test.use({ storageState: { cookies: [], origins: [] } }).
    storageState: {
      cookies: [],
      origins: [{ origin: `http://localhost:${port}`, localStorage: [{ name: "mp.tour.v1", value: "1" }] }],
    },
  },
  projects: [
    // CI runs these in jobs of their own (.github/workflows/ci.yml): a project that is not there does not run.
    { name: "desktop", use: { ...devices["Desktop Chrome"] }, testIgnore: "visual/**" },
    { name: "phone", use: { ...devices["Pixel 7"] }, testIgnore: "visual/**" },
    // The tests of the look set the size of the portal themselves.
    {
      name: "look",
      use: { ...devices["Desktop Chrome"] },
      testMatch: "visual/*.spec.ts",
      testIgnore: PICTURES,
    },
    { name: "pictures", use: { ...devices["Desktop Chrome"] }, testMatch: PICTURES },
  ],
  webServer: {
    command: `pnpm build && pnpm preview --port ${port} --strictPort`,
    env: { E2E_PAGES: "1" },
    port,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
