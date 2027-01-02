import type { Pasted } from "../core/outline";
import { webAddress } from "./webImage";

const marks: Record<string, string> = { B: "**", STRONG: "**", I: "*", EM: "*", DEL: "~~", S: "~~", STRIKE: "~~", MARK: "==" };
const skipped = new Set(["HEAD", "STYLE", "SCRIPT", "TITLE", "META", "TEMPLATE", "NOSCRIPT", "SVG", "INPUT", "SELECT"]);
const separate = new Set(
  "ADDRESS ARTICLE ASIDE CAPTION CENTER DD DETAILS DIV DL DT FIGCAPTION FIGURE FOOTER HEADER HR MAIN NAV P SECTION SUMMARY TR".split(" "),
);
const formatted = "a[href], b, strong, i, em, del, s, strike, mark, code, pre, img, table, blockquote, li, h1, h2, h3, h4, h5, h6, sup, sub, math";

/** Any address that can be opened from a note, not only those on the web. */
const linkAddress = (url: string | null) =>
  webAddress(url) ?? (/^(?!https?:|javascript:|data:)[a-z][\w+.-]+:[^\s()<>]+$/i.test(url ?? "") ? url : null);

/** Puts markers around text, outside of which its surrounding spaces stay. */
const wrap = (text: string, mark: string) =>
  text.replace(/^(\s*)([\s\S]*?)(\s*)$/, (all, before, inner, after) => (inner ? before + mark + inner + [...mark].reverse().join("") + after : all));

/** The marks an element asks for, by its tag or its style. */
function marksOf(element: HTMLElement | MathMLElement): string[] {
  const { fontWeight, fontStyle, textDecorationLine, textDecoration } = element.style;
  const mark = marks[element.tagName];
  // Google Docs wraps everything in a <b> that is not bold.
  if (mark === "**" && (fontWeight === "normal" || fontWeight === "400")) return [];
  if (mark) return [mark];
  if (element.tagName !== "SPAN") return [];
  return [
    /^(bold|[6-9]00)/.test(fontWeight) ? "**" : "",
    fontStyle === "italic" ? "*" : "",
    `${textDecorationLine} ${textDecoration}`.includes("line-through") ? "~~" : "",
  ].filter(Boolean);
}

/**
 * WebKitGTK rewrites pasted HTML, and can drop the space after a link. Puts back the spaces between
 * two pieces of text that the plain text of the copy has.
 */
function restoreSpaces(body: HTMLElement, plain: string) {
  let letters = "";
  const spaced = new Set<number>();
  for (const [part] of plain.matchAll(/\s+|\S/g)) {
    if (/\s/.test(part)) spaced.add(letters.length);
    else letters += part;
  }
  const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
  let end = 0;
  let open = false;
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    const own = node.data.replace(/\s+/g, "");
    // Only text that directly follows what was matched before it, or it may be another occurrence.
    const follows = own !== "" && letters.startsWith(own, end);
    if (follows && open && spaced.has(end) && !/^\s/.test(node.data)) node.data = ` ${node.data}`;
    const at = own ? letters.indexOf(own, end) : -1;
    if (at >= 0 && at - end < 200) end = at + own.length;
    open = own ? !/\s$/.test(node.data) : open && !node.data;
  }
}

/**
 * The blocks for the HTML of a copy, with its formatting as Markdown. Null if there is none to keep,
 * or it comes from a code editor, whose colored text is best pasted as it is.
 */
export function htmlBlocks(html: string, plain: string): Pasted[] | null {
  const { body } = new DOMParser().parseFromString(html, "text/html");
  if ([...body.querySelectorAll("div")].some((div) => div.style.whiteSpace === "pre")) return null;
  if (!body.querySelector(formatted) && ![...body.querySelectorAll("span")].some((span) => marksOf(span).length)) return null;

  restoreSpaces(body, plain);

  const blocks: Pasted[] = [];
  let line = "";
  let depth = 0;
  const flush = () => {
    const text = line
      .split("\n")
      .map((l) => l.replace(/[ \t]+/g, " ").trim())
      .join("\n")
      .replace(/^\n+|\n+$/g, "");
    line = "";
    if (text) blocks.push({ text, depth });
  };

  /** The text of an element that has to stay within one block. */
  const inline = (element: Node, active: Set<string>): string => {
    const outer = [line, blocks.length] as const;
    line = "";
    children(element, active);
    flush();
    const inner = blocks.splice(outer[1]).map((b) => b.text);
    line = outer[0];
    return inner.join("\n");
  };

  const children = (node: Node, active: Set<string>) => node.childNodes.forEach((child) => walk(child, active));

  const walk = (node: Node, active: Set<string>) => {
    if (node.nodeType === Node.TEXT_NODE) {
      line += node.textContent!.replace(/\s+/g, " ");
      return;
    }
    if (!(node instanceof HTMLElement || node instanceof MathMLElement)) return;
    const tag = node.tagName.toUpperCase();
    if (skipped.has(tag) || node.style.display === "none") return;
    if (tag === "MATH") {
      const tex = node.querySelector('annotation[encoding="application/x-tex"]')?.textContent?.trim();
      line += tex ? `$${tex}$` : node.textContent!.replace(/\s+/g, " ").trim();
    } else if (node.namespaceURI === "http://www.w3.org/1998/Math/MathML") children(node, active);
    else if (tag === "BR") line += "\n";
    else if (tag === "IMG") {
      const address = webAddress(node.getAttribute("src"));
      const alt = node.getAttribute("alt")?.replace(/[[\]\s]+/g, " ").trim() ?? "";
      // `mldoc` reads a `!` that touches a word as text.
      if (address) line += `${/\S$/.test(line) ? " " : ""}![${alt}](${address})`;
    } else if (tag === "A") {
      const text = inline(node, active).replace(/\n+/g, " ");
      const address = linkAddress(node.getAttribute("href"));
      const space = (edge: RegExp) => (edge.test(node.textContent!) ? " " : "");
      let link = text;
      if (address && text.includes("![")) {
        // A linked image would not show, so the link follows it.
        const image = node.querySelector("img")!;
        if (webAddress(image.getAttribute("src")) !== address) link = `${text} [${image.alt.replace(/[[\]\s]+/g, " ").trim() || "link"}](${address})`;
      } else if (address && text) {
        const bare = text === node.getAttribute("href") || text === address;
        // A label that starts or ends with a bracket would be read as a page link.
        const label = /^\[|\]$/.test(text) ? text.replaceAll("[", "(").replaceAll("]", ")") : text;
        link = bare ? address : `[${label}](${address})`;
      }
      line += space(/^\s/) + link + space(/\s$/);
    } else if (tag === "SUP" && node.querySelector("a") && /^\s*\[.*\]\s*$/.test(node.textContent!)) {
      // A marker such as [citation needed] is no longer raised, so it is set apart by a space.
      const from = line.length;
      children(node, active);
      const marker = line.slice(from).trim().replace(/^\[\s+/, "[").replace(/\s+\]$/, "]");
      line = line.slice(0, from) + (/\S$/.test(line.slice(0, from)) ? " " : "") + marker;
    } else if ((tag === "SUP" || tag === "SUB") && !node.querySelector("a")) {
      const text = inline(node, active).replace(/\n+/g, " ");
      if (text) line += `${tag === "SUP" ? "^" : "_"}{${text}}`;
    } else if (tag === "PRE") {
      flush();
      const code = node.textContent!.replace(/\n$/, "");
      const fence = code.includes("```") ? "~~~" : "```";
      const language = /language-([\w+-]+)/.exec(node.innerHTML)?.[1] ?? "";
      if (code.trim()) blocks.push({ text: `${fence}${language}\n${code}\n${fence}`, depth });
    } else if (tag === "CODE") {
      const code = node.textContent!.replace(/\s+/g, " ");
      const fence = code.includes("`") ? "``" : "`";
      line += code.trim() ? fence + code + fence : code;
    } else if (/^H[1-6]$/.test(tag)) {
      flush();
      // Headings are bold already.
      const text = inline(node, new Set([...active, "**"])).replace(/\n+/g, " ");
      if (text) blocks.push({ text: `${"#".repeat(Number(tag[1]))} ${text}`, depth });
    } else if (tag === "UL" || tag === "OL") {
      flush();
      const outer = depth;
      const nested = node.parentElement?.closest("li") ? 1 : 0;
      depth += nested;
      children(node, active);
      flush();
      depth = outer;
    } else if (tag === "LI") {
      flush();
      children(node, active);
      flush();
    } else if (tag === "BLOCKQUOTE") {
      flush();
      const quote = inline(node, active);
      if (quote) blocks.push({ text: quote.replace(/^/gm, "> "), depth });
    } else if (tag === "TABLE") {
      flush();
      const table = node as HTMLTableElement;
      if (table.caption) walk(table.caption, active);
      flush();
      const rows = [...table.rows]
        .map((row) => [...row.cells].map((cell) => inline(cell, active).replace(/\n+/g, " ").replaceAll("|", "\\|")))
        .filter((cells) => cells.some(Boolean));
      if (!rows.length) return;
      const width = Math.max(...rows.map((cells) => cells.length));
      const write = (cells: string[]) => `| ${Array.from({ length: width }, (_, i) => cells[i] ?? "").join(" | ")} |`;
      const lines = [write(rows[0]), `|${"---|".repeat(width)}`, ...rows.slice(1).map(write)];
      blocks.push({ text: lines.join("\n"), depth });
    } else if (separate.has(tag)) {
      // The first paragraph of a list item is the item itself.
      flush();
      children(node, active);
      flush();
    } else {
      const added = marksOf(node).filter((mark) => !active.has(mark));
      const from = line.length;
      const count = blocks.length;
      children(node, new Set([...active, ...added]));
      // Not around several blocks, where the markers would not pair up.
      if (added.length && blocks.length === count) {
        line = line.slice(0, from) + added.reduceRight((text, mark) => wrap(text, mark), line.slice(from));
      }
    }
  };

  children(body, new Set());
  flush();
  return blocks.length ? blocks : null;
}
