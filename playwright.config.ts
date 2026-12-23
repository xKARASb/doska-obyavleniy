import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "tests/e2e",
  globalSetup: "./tests/e2e/setup.ts",
  workers: 1,
  timeout: 85000,
  expect: { timeout: 8000 },
  use: { baseURL: "http://127.0.0.1:3000", trace: "retain-on-failure" },
  reporter: "list",
});
