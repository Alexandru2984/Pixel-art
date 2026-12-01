import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  timeout: 30000,
  retries: 0,
  reporter: "list",
  outputDir: "../.artifacts/browser",
  use: {
    baseURL: "http://127.0.0.1:19041",
    hasTouch: true,
    headless: true,
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },
  webServer: {
    command: "node e2e/server.cjs",
    url: "http://127.0.0.1:19041/api/health",
    reuseExistingServer: false,
    timeout: 20000,
  },
});
