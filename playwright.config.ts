import { loadEnvConfig } from "@next/env";
import { defineConfig, devices } from "@playwright/test";

loadEnvConfig(process.cwd(), true);
const url = new URL(process.env.E2E_BASE_URL || "http://localhost:3000");
if (url.protocol !== "http:" || !["localhost", "127.0.0.1"].includes(url.hostname)) {
  throw new Error("Set E2E_BASE_URL to a local HTTP origin for the disposable browser tests.");
}

export default defineConfig({
  testDir: "./tests/e2e",
  timeout: 120_000,
  expect: { timeout: 15_000 },
  workers: 1,
  reporter: "list",
  use: { ...devices["Desktop Chrome"], baseURL: url.origin, timezoneId: "Africa/Lagos", trace: "retain-on-failure" },
  webServer: {
    command: "npm run build && npm run start -- --hostname " + url.hostname + " --port " + (url.port || "80"),
    url: url.origin,
    timeout: 240_000,
    reuseExistingServer: !process.env.CI,
    env: { NEXT_PUBLIC_SITE_URL: url.origin },
  },
});
