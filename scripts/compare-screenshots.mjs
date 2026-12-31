// Says how much new screenshots differ from those in docs/. With --update, those that differ enough replace them.
import { appendFileSync, copyFileSync, existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "@playwright/test";

const args = process.argv.slice(2);
const update = args.includes("--update");
const folder = args.find((arg) => arg !== "--update") ?? "screenshots";
/** Percent of the pixels. Low, as a small change such as a border along one block is only a few hundredths. */
const threshold = 0.01;
/** How far a color channel, of 255, may be off before a pixel counts as different. */
const tolerance = 2;

const names = readdirSync(folder).filter((name) => name.endsWith(".png") && existsSync(join("docs", name)));
if (!names.length) throw new Error(`No screenshots in ${folder} to compare with docs/`);

const source = (path) => `data:image/png;base64,${readFileSync(path).toString("base64")}`;
const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage();
  for (const name of names) {
    const percent = await page.evaluate(
      async ({ before, after, tolerance }) => {
        const [a, b] = await Promise.all(
          [before, after].map(async (url) => createImageBitmap(await (await fetch(url)).blob())),
        );
        if (a.width !== b.width || a.height !== b.height) return 100;
        const context = new OffscreenCanvas(a.width, a.height).getContext("2d", { willReadFrequently: true });
        const pixels = (image) => {
          context.drawImage(image, 0, 0);
          return context.getImageData(0, 0, a.width, a.height).data;
        };
        const old = pixels(a);
        const now = pixels(b);
        let different = 0;
        for (let i = 0; i < old.length; i += 4) {
          if ([0, 1, 2].some((c) => Math.abs(old[i + c] - now[i + c]) > tolerance)) different++;
        }
        return (100 * different) / (a.width * a.height);
      },
      { before: source(join("docs", name)), after: source(join(folder, name)), tolerance },
    );
    const changed = percent > threshold;
    const line = `${name}: ${percent.toFixed(2)}% of pixels differ (threshold ${threshold}%)${changed ? ", over it" : ""}`;
    console.log(line);
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `- ${line}\n`);
    if (changed && update) copyFileSync(join(folder, name), join("docs", name));
  }
} finally {
  await browser.close();
}
