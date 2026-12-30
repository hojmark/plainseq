import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "e2e",
  // Uses the installed Google Chrome instead of downloading a browser.
  use: { baseURL: "http://localhost:1420", channel: "chrome" },
  webServer: { command: "npm run dev", url: "http://localhost:1420", reuseExistingServer: true },
});
