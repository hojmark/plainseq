import { execFileSync } from "node:child_process";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { thirdPartyNotices } from "./scripts/third-party-notices.ts";

function commit() {
  try {
    return execFileSync("git", ["rev-parse", "--short=7", "HEAD"], { encoding: "utf8" }).trim();
  } catch {
    return "unknown";
  }
}

export default defineConfig({
  define: { __COMMIT__: JSON.stringify(commit()) },
  plugins: [react(), thirdPartyNotices()],
  clearScreen: false,
  server: { port: 1420, strictPort: true },
});
