import { defineConfig, devices } from "@playwright/test";

// The app runs in a plain browser here, with the Tauri bridge replaced by a scripted backend
// (tests/e2e/mockBackend.ts). Set PW_CHROME_PATH to use an installed Chrome instead of the bundled one.
const chromePath = process.env.PW_CHROME_PATH;

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  reporter: [["list"]],
  use: {
    baseURL: "http://localhost:1420",
    trace: "retain-on-failure",
    ...devices["Desktop Chrome"],
    launchOptions: chromePath ? { executablePath: chromePath } : {},
  },
  webServer: {
    command: "npm run dev -- --port 1420 --strictPort",
    url: "http://localhost:1420",
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});
