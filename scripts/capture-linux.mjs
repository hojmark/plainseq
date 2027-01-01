import { mkdirSync } from "node:fs";
import { spawn } from "node:child_process";
import { dirname, resolve } from "node:path";
import { chromium } from "@playwright/test";

const url = "http://127.0.0.1:1420";
const output = resolve(process.argv[2] ?? "screenshots/linux.png");
const dark = output.replace(/(\.[^./]*)?$/, "-dark$1");
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

async function serving() {
  try {
    return (await fetch(url)).ok;
  } catch {
    return false;
  }
}

let server;
let browser;
try {
  if (!(await serving())) {
    server = spawn("npm", ["run", "dev", "--", "--host", "127.0.0.1"], { stdio: "ignore" });
    const deadline = Date.now() + 30_000;
    while (!(await serving())) {
      if (server.exitCode !== null) throw new Error(`Vite exited with status ${server.exitCode}`);
      if (Date.now() > deadline) throw new Error(`Timed out waiting for ${url}`);
      await sleep(250);
    }
  }

  // Subpixel antialiasing, the default on some systems, gives text colored edges in an image.
  browser = await chromium.launch({ channel: "chrome", args: ["--disable-lcd-text"] });
  mkdirSync(dirname(output), { recursive: true });
  for (const [theme, path] of [["light", output], ["dark", dark]]) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1100 }, deviceScaleFactor: 1 });
    await page.addInitScript((theme) => {
      localStorage.setItem("theme", theme);
      localStorage.setItem("sidebar-favorites", "true");
    }, theme);
    await page.goto(`${url}/?graph=showcase`);
    await page.locator(".layout").waitFor();
    await page.locator("h1.title", { hasText: "Jan 1st, 2027" }).click();
    await page.getByRole("button", { name: "Favorites" }).waitFor();
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path });
    console.log(`Saved Linux screenshot to ${path}`);
    await page.close();
  }
} finally {
  await browser?.close();
  server?.kill("SIGTERM");
}
