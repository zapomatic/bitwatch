// @ts-check
import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/e2e",
  use: {
    baseURL: "http://localhost:3120",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  webServer: [
    {
      command: "node tests/e2e/api.mock.js",
      port: 3006,
      timeout: 60000,
      reuseExistingServer: !process.env.CI,
      stdout: "pipe",
      stderr: "pipe",
    },
    {
      command: "node tests/e2e/start-server.js",
      env: { NODE_ENV: "test", PORT: "3119" },
      port: 3119,
      timeout: 60000,
      reuseExistingServer: false,
      gracefulShutdown: { signal: "SIGTERM", timeout: 5000 },
      stdout: "pipe",
      stderr: "pipe",
    },
    {
      command: "cd client && NODE_ENV=production npm run start:e2e",
      port: 3120,
      timeout: 60000,
      reuseExistingServer: !process.env.CI,
    },
  ],
  workers: 1,
  reporter: "list",
  timeout: 300000,
  expect: {
    timeout: 10000,
  },
  // A retry would reuse the server and the data left by the failed attempt
  retries: 0,
});
