// Writes a made-up graph to test-data/graph, for timing. Every run gives the same files.
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../test-data/graph", import.meta.url));

let seed = 1;
/** mulberry32 */
function random() {
  let t = (seed += 0x6d2b79f5);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const int = (min, max) => min + Math.floor(random() * (max - min + 1));
const pick = (list) => list[int(0, list.length - 1)];
const times = (n, make) => Array.from({ length: n }, make);

const syllables = ["ka", "lo", "mi", "ner", "tu", "vos", "pel", "da", "ri", "sun", "bø", "æl", "å"];
const words = times(2000, () => times(int(1, 3), () => pick(syllables)).join(""));
const sentence = () => times(int(8, 40), () => pick(words)).join(" ");

const journals = 1100;
const pages = times(700, (_, i) => `${i % 5 ? "" : `${pick(["projects", "areas", "notes"])}/`}${pick(words)} ${i}`);

const inline = () => {
  const r = random();
  if (r < 0.1) return `${sentence()} [[${pick(pages)}]]`;
  if (r < 0.14) return `${sentence()} #${pick(words)}`;
  if (r < 0.17) return `${pick(["TODO", "DOING", "DONE"])} ${sentence()}`;
  if (r < 0.2) return `${sentence()} [${pick(words)}](https://example.com/${pick(words)})`;
  if (r < 0.23) return `**${pick(words)}** ${sentence()} \`${pick(words)}\``;
  return sentence();
};

function block(depth) {
  const indent = "\t".repeat(depth);
  const r = random();
  if (r < 0.02) return `${indent}- \`\`\`js\n${indent}  const ${pick(["a", "b"])} = "${sentence()}";\n${indent}  \`\`\`\n`;
  if (r < 0.04) return `${indent}- > ${sentence()}\n`;
  if (r < 0.06) return `${indent}- ${inline()}\n${indent}  ${pick(["id", "source"])}:: ${pick(words)}\n`;
  return `${indent}- ${inline()}\n`;
}

/** A file of about `size` bytes. */
function file(size, properties) {
  let text = properties;
  let depth = 0;
  while (Buffer.byteLength(text) < size) {
    text += block(depth);
    depth = Math.max(0, Math.min(4, depth + pick([-1, 0, 0, 1])));
  }
  return text;
}

const count = journals + pages.length;
// A few large files, as real graphs have; the rest are mostly small.
const large = new Map([[journals, 1_050_000], [journals + 1, 1_050_000]]);
while (large.size < 22) large.set(int(0, count - 1), int(12_000, 120_000));

rmSync(root, { recursive: true, force: true });
for (const dir of ["journals", "pages", "logseq"]) mkdirSync(`${root}/${dir}`, { recursive: true });
writeFileSync(`${root}/logseq/config.edn`, `{:file/name-format :triple-lowbar\n :favorites ["${pages[0]}" "${pages[1]}"]}\n`);

let bytes = 0;
for (let i = 0; i < count; i++) {
  const size = large.get(i) ?? Math.round(40 + random() ** 3 * 4000);
  let path, properties = "";
  if (i < journals) {
    const day = new Date(Date.UTC(2026, 11, 31 - i)).toISOString().slice(0, 10);
    path = `journals/${day.replaceAll("-", "_")}.md`;
  } else {
    const title = pages[i - journals];
    path = `pages/${title.replaceAll("/", "___")}.md`;
    if (random() < 0.3) properties = `tags:: ${pick(words)}, ${pick(words)}\nicon:: 📄\n\n`;
  }
  const text = file(size, properties);
  bytes += Buffer.byteLength(text);
  writeFileSync(`${root}/${path}`, text);
}
console.log(`${count} files, ${(bytes / 1e6).toFixed(1)} MB in ${root}`);
