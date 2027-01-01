// How references are rewritten follows replace-old-page! in Logseq OG (github.com/logseq/og, AGPL-3.0):
// src/main/frontend/handler/page.cljs. Modified in 2027.

import { ednGet } from "./edn";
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

// The built-in properties are those of Logseq OG, in deps/graph-parser/src/logseq/graph_parser/property.cljs
// and src/main/frontend/extensions/srs.cljs.
const builtIn = new Set(
  `title icon template template-including-parent public filters exclude-from-graph-view logseq.query/nlp-date
  macro filetags alias aliases tags logseq.color logseq.table.version logseq.table.compact logseq.table.headers
  logseq.table.hover logseq.table.borders logseq.table.stripes logseq.table.max-width id custom-id
  background-color heading collapsed created-at updated-at last-modified-at query-table
  query-properties query-sort-by query-sort-desc ls-type hl-type hl-page hl-stamp hl-color logseq.macro-name
  logseq.macro-arguments logseq.order-list-type logseq.tldraw.page logseq.tldraw.shape todo doing now later done
  card-last-interval card-repeats card-last-reviewed card-next-schedule card-ease-factor card-last-score`.split(/\s+/),
);

/** A property's name as Logseq reads it. */
const propertyName = (text: string) => key(text).replace(/[ _]/g, "-");

/**
 * How the property named after a page is renamed with it, or null if there is none to rename: Logseq
 * links a property to the page of its name, unless it is built in or `config.edn` says otherwise. `to`
 * is null if the new name cannot be that of a property.
 */
export function propertyRename(from: string, to: string, config: string): { from: string; to: string | null } | null {
  const old = key(from);
  if (builtIn.has(old) || /[\s_]/.test(old) || ednGet(config, ":property-pages/enabled?") === "false") return null;
  const excluded = ednGet(config, ":property-pages/excludelist")?.match(/(?<=:)[^\s,#{}:]+/g) ?? [];
  if (excluded.map(propertyName).includes(old)) return null;
  const next = key(to).replace(/\s+/g, "-").replace(/_/g, "-");
  if (next === old) return null;
  const valid = /^[^\s:"^(){}[\],;#\\/`]+$/.test(next) && !builtIn.has(next);
  return { from: old, to: valid ? next : null };
}

const propertyLine = /^([ \t]*(?:- )?)([^\s:]+)(?=::(?: |\r?$))/;

/**
 * The text with the property `from` renamed to `to`, wherever `mldoc` reads it as one. A block that has
 * `to` already is left as it is, and reported by `clash`, as is everything with a null `to`.
 */
export function renameProperty(text: string, from: string, to: string | null): { text: string; clash: boolean } {
  // Marked first, as for links, to leave code and the like alone.
  let n = 0;
  const mark = (line: string) =>
    line.replace(propertyLine, (whole, start, name) => (propertyName(name) === from ? `${start}qz${n++}zq` : whole));
  const marked = text.split("\n").map(mark).join("\n");
  if (!n) return { text, clash: false };
  const properties = JSON.stringify(drawers(parse(marked)));

  const { preamble, blocks } = parseDoc(text);
  let i = 0;
  let clash = false;
  const parts = [preamble, ...blocks.map((b) => b.raw)].map((part) => {
    const lines = part.split("\n");
    const taken = !!to && lines.some((line) => propertyName(propertyLine.exec(line)?.[2] ?? "") === to);
    return lines
      .map((line) => {
        const name = propertyLine.exec(line)?.[2];
        if (name === undefined || propertyName(name) !== from || !properties.includes(`qz${i++}zq`)) return line;
        if (!to || taken) {
          clash = true;
          return line;
        }
        return line.replace(propertyLine, (_, start) => start + to);
      })
      .join("\n");
  });
  return { text: parts.join(""), clash };
}

function drawers(node: unknown, out: unknown[] = []): unknown[] {
  if (Array.isArray(node) && node[0] === "Property_Drawer") out.push(node[1].map(([name]: [string]) => name));
  else if (node && typeof node === "object") Object.values(node).forEach((child) => drawers(child, out));
  return out;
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
