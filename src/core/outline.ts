import { parse, refs } from "./parse";
import { clickTask, metadata, splice, type TaskChange, type TaskConfig } from "./tasks";

export interface Block {
  /** Exact source slice, including line endings. */
  raw: string;
  indent: string;
  bullet: boolean;
  refs: string[];
}

/** `preamble + blocks.map(b => b.raw).join("")` is always the original file. */
export interface Doc {
  preamble: string;
  blocks: Block[];
  eol: string;
  refs: string[];
  /** The part of `refs` found above the first block, such as page tags. */
  preambleRefs: string[];
}

export const serialize = (doc: Doc): string => doc.preamble + doc.blocks.map((b) => b.raw).join("");

export function parseDoc(text: string): Doc {
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const bytes = new TextEncoder().encode(text);
  const decoder = new TextDecoder("utf-8", { ignoreBOM: true });
  const items = parse(text);

  const starts: number[] = [];
  for (const [[type], { start_pos }] of items) {
    if (type !== "Heading") continue;
    // Snap to the start of the line so that indentation belongs to the block.
    const start = bytes.lastIndexOf(10, start_pos) + 1;
    if (start !== starts[starts.length - 1]) starts.push(start);
  }

  const slice = (from: number, to?: number) => decoder.decode(bytes.subarray(from, to));
  const blockRefs: string[][] = starts.map(() => []);
  const all: string[] = [];
  const preambleRefs: string[] = [];
  for (const [node, { start_pos }] of items) {
    const found = refs(node);
    all.push(...found);
    let i = starts.length - 1;
    while (i >= 0 && starts[i] > start_pos) i--;
    // A heading's start may sit after its line start, never before it.
    (i >= 0 ? blockRefs[i] : preambleRefs).push(...found);
  }

  return {
    preamble: slice(0, starts[0] ?? bytes.length),
    blocks: starts.map((start, i) => {
      const raw = slice(start, starts[i + 1]);
      const indent = /^[ \t]*/.exec(raw)![0];
      const bullet = /^-(\s|$)/.test(raw.slice(indent.length));
      return { raw, indent, bullet, refs: blockRefs[i] };
    }),
    eol,
    refs: all,
    preambleRefs,
  };
}

const trailing = (raw: string) => /(\r?\n)*$/.exec(raw)![0];

/** The block's Markdown without bullet and indentation, as shown in the editor. */
export function body(block: Block): string {
  const lines = block.raw.slice(0, block.raw.length - trailing(block.raw).length).split(/\r?\n/);
  const width = block.indent.length + (block.bullet ? 2 : 0);
  return lines
    .map((line, i) => {
      if (i === 0) return line.slice(block.indent.length).replace(block.bullet ? /^-[ \t]?/ : /^/, "");
      const space = /^[ \t]*/.exec(line)![0].length;
      return line.slice(Math.min(space, width));
    })
    .join("\n");
}

function format(text: string, indent: string, bullet: boolean, eol: string): string {
  return text
    .split("\n")
    .map((line, i) => {
      if (i === 0) return bullet ? indent + (line ? `- ${line}` : "-") : indent + line;
      return line ? indent + (bullet ? "  " : "") + line : "";
    })
    .join(eol);
}

/**
 * The text holding the page's properties: the lines above the first block, or a first block that is
 * nothing but properties.
 */
export function pageProperties({ preamble, blocks }: Doc): string {
  if (preamble.trim()) return preamble;
  const first = blocks[0] ? body(blocks[0]) : "";
  return first.split("\n").every((line) => /^([^\s:]+::( .*)?)?$/.test(line)) ? first : "";
}

export function depths(blocks: Block[]): number[] {
  const stack: number[] = [];
  return blocks.map((block) => {
    const width = block.indent.replace(/\t/g, "  ").length;
    while (stack.length && stack[stack.length - 1] >= width) stack.pop();
    stack.push(width);
    return stack.length - 1;
  });
}

/** Index just past the last descendant of block `i`. */
function subtreeEnd(depth: number[], i: number): number {
  let end = i + 1;
  while (end < depth.length && depth[end] > depth[i]) end++;
  return end;
}

/** Re-parse so that every operation returns blocks consistent with the text. */
const rebuild = (preamble: string, blocks: Block[]) => parseDoc(preamble + blocks.map((b) => b.raw).join(""));

const withRaw = (block: Block, raw: string): Block => ({ ...block, raw });

export function setBody(doc: Doc, i: number, text: string): Doc {
  const block = doc.blocks[i];
  const clean = text.replace(/\n+$/, "");
  if (clean === body(block)) return doc;
  const blocks = [...doc.blocks];
  blocks[i] = withRaw(block, format(clean, block.indent, block.bullet, doc.eol) + trailing(block.raw));
  return rebuild(doc.preamble, blocks);
}

/** A click on the checkbox or marker of block `i`. Everything else in the block stays as it is. */
export function changeTask(doc: Doc, i: number, change: TaskChange, config: TaskConfig, now?: Date): Doc {
  const block = doc.blocks[i];
  const prefix = block.bullet ? /^[ \t]*-[ \t]?/.exec(block.raw)![0] : block.indent;
  const text = block.raw.slice(prefix.length, block.raw.length - trailing(block.raw).length);
  const layout = { pad: block.indent + (block.bullet ? "  " : ""), eol: doc.eol };
  const splices = clickTask(text, change, config, layout, now);
  if (!splices.length) return doc;
  const blocks = [...doc.blocks];
  blocks[i] = withRaw(block, prefix + splice(text, splices) + trailing(block.raw));
  return rebuild(doc.preamble, blocks);
}

function insert(doc: Doc, at: number, indent: string, text: string): Doc {
  const blocks = [...doc.blocks];
  let preamble = doc.preamble;
  const block: Block = { raw: format(text, indent, true, doc.eol) + doc.eol, indent, bullet: true, refs: [] };
  if (at > 0) {
    const previous = blocks[at - 1];
    if (!previous.raw.endsWith("\n")) blocks[at - 1] = withRaw(previous, previous.raw + doc.eol);
  } else if (preamble && !preamble.endsWith("\n")) {
    preamble += doc.eol;
  }
  blocks.splice(at, 0, block);
  return rebuild(preamble, blocks);
}

export const append = (doc: Doc, text = ""): Doc => insert(doc, doc.blocks.length, "", text);

/** Enter: splits block `i` at `cursor` of `text`. Returns the index of the new block. */
export function split(doc: Doc, i: number, text: string, cursor: number): { doc: Doc; index: number } {
  const block = doc.blocks[i];
  // At the very start, an empty block goes above and block `i` stays as it is, properties included.
  if (!text.slice(0, cursor).trim() && text.slice(cursor).trim()) {
    return { doc: insert(setBody(doc, i, text), i, block.indent, ""), index: i + 1 };
  }

  // Properties, dates and the logbook stay with the block they describe.
  const stays = metadata(text).slice(text.slice(0, cursor).split("\n").length - 1);
  const rest = text.slice(cursor).split("\n");
  const moved = rest.filter((_, n) => n === 0 || !stays[n]).join("\n").replace(/^\n+|\n+$/g, "");
  const kept = [text.slice(0, cursor).replace(/\n+$/, ""), ...rest.filter((_, n) => n > 0 && stays[n])].join("\n");

  const depth = depths(doc.blocks);
  const hasChildren = subtreeEnd(depth, i) > i + 1;
  const indent = doc.blocks[hasChildren ? i + 1 : i].indent;
  // Both halves are written in one step: parsing in between could move the block boundaries.
  const raw =
    format(kept, block.indent, block.bullet, doc.eol) +
    doc.eol +
    format(moved, indent, true, doc.eol) +
    (trailing(block.raw) || doc.eol);
  const blocks = [...doc.blocks];
  blocks[i] = withRaw(block, raw);
  return { doc: rebuild(doc.preamble, blocks), index: i + 1 };
}

export function remove(doc: Doc, i: number): Doc {
  return rebuild(doc.preamble, doc.blocks.filter((_, n) => n !== i));
}

function reindent(doc: Doc, i: number, end: number, indent: string): Doc {
  const old = doc.blocks[i].indent;
  const blocks = doc.blocks.map((block, n) => {
    if (n < i || n >= end) return block;
    const raw = block.raw.replace(/^.*$/gm, (line) => (line.startsWith(old) && line.trim() ? indent + line.slice(old.length) : line));
    return withRaw(block, raw);
  });
  return rebuild(doc.preamble, blocks);
}

export function indent(doc: Doc, i: number): Doc {
  const depth = depths(doc.blocks);
  let sibling = i - 1;
  while (sibling >= 0 && depth[sibling] > depth[i]) sibling--;
  if (sibling < 0 || depth[sibling] !== depth[i]) return doc;
  const child = sibling + 1 < i ? doc.blocks[sibling + 1].indent : doc.blocks[sibling].indent + "\t";
  return reindent(doc, i, subtreeEnd(depth, i), child);
}

export function outdent(doc: Doc, i: number): Doc {
  const depth = depths(doc.blocks);
  if (depth[i] === 0) return doc;
  let parent = i - 1;
  while (depth[parent] >= depth[i]) parent--;
  return reindent(doc, i, subtreeEnd(depth, i), doc.blocks[parent].indent);
}
