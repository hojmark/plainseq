// Collects the licenses of what is built into the app, for the settings. Made at build time, so that
// dependency updates cannot leave the list behind.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Plugin } from "vite";
import { check } from "./licenses";

const id = "virtual:third-party-notices";
const targets = ["x86_64-unknown-linux-gnu", "aarch64-linux-android"];
const licenseFile = /^(licen[sc]e|copying|copyright|notice|unlicense)/i;

interface Notice {
  name: string;
  text: string;
}

// Offered under either, so one of the two texts is enough.
const either = /^(MIT( OR |\/)Apache-2\.0|Apache-2\.0( OR |\/)MIT)$/;

function licenseTexts(dir: string, license = ""): string[] {
  const files = readdirSync(dir).filter(
    (file) => licenseFile.test(file) && !file.endsWith(".spdx") && statSync(join(dir, file)).isFile(),
  );
  const chosen = either.test(license) ? files.filter((file) => /mit/i.test(file)) : [];
  return (chosen.length ? chosen : files)
    .sort()
    .map((file) => readFileSync(join(dir, file), "utf8").trim());
}

const mit = (holder: string) => `MIT License

Copyright (c) ${holder}

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
documentation files (the "Software"), to deal in the Software without restriction, including without limitation the
rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit
persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the
Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE
WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR
OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.`;

const bsd3 = (holder: string) => `Copyright (c) ${holder}

Redistribution and use in source and binary forms, with or without modification, are permitted provided that the
following conditions are met:

1. Redistributions of source code must retain the above copyright notice, this list of conditions and the following
   disclaimer.
2. Redistributions in binary form must reproduce the above copyright notice, this list of conditions and the following
   disclaimer in the documentation and/or other materials provided with the distribution.
3. Neither the name of the copyright holder nor the names of its contributors may be used to endorse or promote
   products derived from this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES,
INCLUDING, BUT NOT LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL,
SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY,
WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.`;

function npmNotices(root: string): Notice[] {
  const read = (dir: string) => JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
  const notices = new Map<string, Notice>();
  const queue: string[] = Object.keys(read(root).dependencies);
  while (queue.length) {
    const name = queue.pop()!;
    if (notices.has(name)) continue;
    const dir = join(root, "node_modules", name);
    const pkg = read(dir);
    const title = `${name} ${pkg.version}`;
    check(name, pkg.license);
    if (name === "mldoc") {
      // Its dependencies are only for its command line.
      notices.set(name, {
        name: title,
        text: "AGPL-3.0, the same license as Plainseq. Source: https://github.com/logseq/mldoc",
      });
      continue;
    }
    const texts = licenseTexts(dir, pkg.license);
    notices.set(name, { name: title, text: texts.join("\n\n") || mit(`the authors of ${name}`) });
    queue.push(...Object.keys(pkg.dependencies ?? {}));
  }
  return [...notices.values()];
}

/** The crates linked into the app, without those that only run while building. */
function crates(root: string, target: string): any[] {
  const metadata = JSON.parse(
    execFileSync(
      "cargo",
      ["metadata", "--format-version", "1", "--locked", "--filter-platform", target],
      { cwd: join(root, "src-tauri"), encoding: "utf8", maxBuffer: 100 * 1024 * 1024 },
    ),
  );
  const packages = new Map<string, any>(metadata.packages.map((p: any) => [p.id, p]));
  const nodes = new Map<string, any>(metadata.resolve.nodes.map((n: any) => [n.id, n]));
  const seen = new Set<string>();
  const queue: string[] = [metadata.resolve.root];
  while (queue.length) {
    const next = queue.pop()!;
    if (seen.has(next)) continue;
    seen.add(next);
    for (const dep of nodes.get(next).deps) {
      const macro = packages.get(dep.pkg).targets.some((t: any) => t.kind.includes("proc-macro"));
      if (!macro && dep.dep_kinds.some((k: any) => k.kind === null)) queue.push(dep.pkg);
    }
  }
  seen.delete(metadata.resolve.root);
  return [...seen].map((s) => packages.get(s));
}

function crateNotices(root: string): Notice[] {
  const all = new Map<string, any>(targets.flatMap((t) => crates(root, t)).map((p) => [p.id, p]));
  return [...all.values()].map((p) => {
    const name = `${p.name} ${p.version}`;
    check(p.name, p.license);
    const texts = licenseTexts(dirname(p.manifest_path), p.license ?? "");
    if (texts.length) return { name, text: texts.join("\n\n") };
    const holder = p.authors.join(", ") || `the authors of ${p.name}`;
    let text = `${p.license}. Copyright (c) ${holder}. Source: https://crates.io/crates/${p.name}`;
    // Apache-2.0 and MPL-2.0 are printed in full for other crates.
    if (p.license === "MIT") text = mit(holder);
    if (p.license === "BSD-3-Clause") text = bsd3(holder);
    return { name, text };
  });
}

function androidNotice(root: string): Notice {
  const gradle = readFileSync(join(root, "src-tauri/gen/android/app/build.gradle.kts"), "utf8");
  const libraries = [...gradle.matchAll(/^\s*implementation\("([^"]+)"\)/gm)].map((m) => m[1]);
  const apache = join(root, "node_modules/@tauri-apps/api/LICENSE-APACHE-2.0");
  return {
    name: `Android app only: ${libraries.join(", ")}, the libraries they use and the Kotlin standard library`,
    text: readFileSync(apache, "utf8").trim(),
  };
}

function collect(root: string): string {
  const notices = [...npmNotices(root), ...crateNotices(root), androidNotice(root)];
  // Many packages share a license text word for word, so each is printed once.
  const byText = new Map<string, string[]>();
  for (const { name, text } of notices) byText.set(text, [...(byText.get(text) ?? []), name]);
  return [...byText]
    .map(([text, names]) => `${names.sort().join(", ")}\n\n${text}`)
    .sort()
    .join(`\n\n${"-".repeat(40)}\n\n`);
}

export function thirdPartyNotices(): Plugin {
  let root = "";
  return {
    name: "third-party-notices",
    configResolved: (config) => void (root = config.root),
    resolveId: (source) => (source === id ? `\0${id}` : undefined),
    load(source) {
      if (source !== `\0${id}`) return;
      let text: string;
      try {
        if (!existsSync(join(root, "src-tauri/Cargo.toml"))) throw new Error("src-tauri is missing");
        text = collect(root);
      } catch (error) {
        // The browser version can be worked on without Rust, but a release must have the licenses.
        if (process.env.VITE_RELEASE || (error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
        text = "Not included in this build: cargo was not found.";
      }
      return `export default ${JSON.stringify(text)};`;
    },
  };
}
