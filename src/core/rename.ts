// How references are rewritten follows replace-old-page! in Logseq OG (github.com/logseq/og, AGPL-3.0):
// src/main/frontend/handler/page.cljs. Modified in 2027.

import { key } from "./graph";
import { parseDoc } from "./outline";
import { parse } from "./parse";

/** New titles by the `key` of the old ones. */
export type Renames = ReadonlyMap<string, string>;

const plainTag = /^[^\s#[\](),;"]*[^\s#[\](),;".!?:']$/;

/** Inline code by its backticks, as `mldoc` does not look for it in property values. */
const inlineCode = /(``(?:(?!``).)*``|`[^`]*`)/;

type Rewrite = (to: string, write: (name: string) => string, original: string) => string;

/** Every link and tag to a renamed page, passed to `rewrite` in order. */
function eachRef(text: string, renames: Renames, rewrite: Rewrite): string {
  const replaced = (original: string, name: string, write: (name: string) => string) => {
    const to = renames.get(key(name));
    return to === undefined ? original : rewrite(to, write, original);
  };
  return text
    .split("\n")
    .map((line) => {
      const listed = /^([ \t]*(?:- )?tags:: )(.*?)(\r?)$/.exec(line);
      if (listed) {
        const items = listed[2].split(",").map((item) => item.replace(item.trim(), (name) => replaced(name, name, (to) => to)));
        line = listed[1] + items.join(",") + listed[3];
      }
      return line
        .split(inlineCode)
        .map((part, i) =>
          i % 2
            ? part
            : part
                .replace(/\[\[([^[\]]+)\]\]/g, (whole, name) => replaced(whole, name, (to) => `[[${to}]]`))
                .replace(/(^|\s)#([^\s#[\]]+?)(?=[,.]*(?:\s|$))/g, (_, before, name) =>
                  before + replaced(`#${name}`, name, (to) => (plainTag.test(to) ? `#${to}` : `#[[${to}]]`)),
                ),
        )
        .join("");
    })
    .join("\n");
}

function code(node: unknown, out: string[] = []): string[] {
  if (Array.isArray(node) && ["Src", "Example", "Code", "Verbatim"].includes(node[0])) out.push(JSON.stringify(node));
  else if (node && typeof node === "object") Object.values(node).forEach((child) => code(child, out));
  return out;
}

/** The whole text of a file, with links and tags to renamed pages pointing at their new names. */
export function renameRefs(text: string, renames: Renames): string {
  // What is code is for `mldoc` to say, as it decides what is shown as code. So mark each place, and see
  // which marks it reads as code.
  let n = 0;
  const marked = eachRef(text, renames, (_, write) => write(`qz${n++}zq`));
  if (!n) return text;
  const inCode = code(parse(marked)).join();
  let i = 0;
  return eachRef(text, renames, (to, write, original) => (inCode.includes(`qz${i++}zq`) ? original : write(to)));
}

/** Sets the `title::` of a page's file, or adds one. */
export function setTitle(text: string, title: string): string {
  // Neither a byte order mark nor front matter may end up below the new line.
  const front = /^\uFEFF?(---\r?\n[\s\S]*?\r?\n---\r?\n)?/.exec(text)![0];
  if (front) return front + setTitle(text.slice(front.length), title);
  const { preamble, blocks, eol } = parseDoc(text);
  const line = /^([ \t]*(?:- )?title:: *).*?(\r?)$/m;
  const head = preamble.trim() ? preamble : (blocks[0]?.raw ?? "");
  const first = head.split("\n").every((l) => /^[ \t]*(- )?([^\s:]+::( .*)?)?\r?$/.test(l));
  if ((preamble.trim() || first) && line.test(head)) return text.replace(line, (_, before, end) => before + title + end);
  // Into a first block that holds the properties, which a line above it would take their place from.
  if (!preamble.trim() && first && /^- [^\s:]+::/.test(head)) {
    return preamble + text.slice(preamble.length).replace(/^- /, () => `- title:: ${title}${eol}  `);
  }
  return `title:: ${title}${eol}${text}`;
}

/** The names in the `:favorites` of `config.edn`, each renamed, or removed for null. */
export function editFavorites(edn: string, change: (name: string) => string | null): string {
  return edn.replace(/^([^;\n]*:favorites\s+\[)((?:\s|"(?:[^"\\]|\\.)*")*)\]/m, (whole, start, list: string) => {
    let removed = false;
    const next = list.replace(/(\s*)"((?:[^"\\]|\\.)*)"/g, (entry, space, name) => {
      const to = change(name.replace(/\\(.)/g, "$1"));
      if (to === null) {
        removed = true;
        return "";
      }
      return to === name ? entry : `${space}"${to.replace(/["\\]/g, "\\$&")}"`;
    });
    return next === list ? whole : `${start}${removed ? next.trimStart() : next}]`;
  });
}
