// @ts-check
import { defineConfig } from "@playwright/test";
import { apiPort, clientPort, mockApi, serverPort } from "./tests/e2e/lib/ports.js";

export default defineConfig({
  testDir: "./tests/e2e",
  use: {
    baseURL: `http://localhost:${clientPort}`,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  webServer: [
    {
      command: "node tests/e2e/api.mock.js",
      port: apiPort,
      timeout: 60000,
      reuseExistingServer: false,
      stdout: "pipe",
      stderr: "pipe",
    },
    {
      command: "node tests/e2e/start-server.js",
      env: {
        NODE_ENV: "test",
        PORT: String(serverPort),
        MEMPOOL_API: mockApi,
      },
      port: serverPort,
      timeout: 60000,
      reuseExistingServer: false,
      gracefulShutdown: { signal: "SIGTERM", timeout: 5000 },
      stdout: "pipe",
      stderr: "pipe",
    },
    {
      command: "cd client && npm run start:e2e",
      env: { PORT: String(clientPort) },
      port: clientPort,
      timeout: 60000,
      reuseExistingServer: false,
      // Lets the client remove its temporary build directory
      gracefulShutdown: { signal: "SIGTERM", timeout: 5000 },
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
