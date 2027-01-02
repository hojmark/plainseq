import { inFence } from "./fence";
import { parse, refs } from "./parse";
import { clickTask, markerOf, metadata, splice, type Splice, type TaskChange, type TaskConfig } from "./tasks";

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
export function subtreeEnd(depth: number[], i: number): number {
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

/** Whether line `n` is inside a code fence, which can open on the same line as a marker, as in "LATER ```". */
const fenced = (lines: string[], n: number): boolean =>
  inFence(lines.slice(0, n).join("\n").replace(/^(#+ )?([A-Z-]+ )?(?=```|~~~)/, ""));

/** The properties that Logseq keeps out of sight, and out of its editor. */
const hiddenProperty = /^(id|collapsed):: /;

function hiddenLines(lines: string[]): { line: number; name: string }[] {
  return lines.flatMap((text, line) => {
    const name = hiddenProperty.exec(text)?.[1];
    return name && !fenced(lines, line) ? [{ line, name }] : [];
  });
}

/** The block's `id::`, which references point to. */
export function blockId(block: Block): { id: string; line: number } | null {
  const lines = body(block).split("\n");
  const found = hiddenLines(lines).find(({ name }) => name === "id");
  const id = found && lines[found.line].slice(4).trim();
  return found && id ? { id, line: found.line } : null;
}

/** A block's text as it is edited and quoted, without those properties. */
export function shownText(block: Block): string {
  const lines = body(block).split("\n");
  const hidden = new Set(hiddenLines(lines).map(({ line }) => line));
  return lines.filter((_, n) => !hidden.has(n)).join("\n");
}

/**
 * Puts the block's hidden properties back into its edited text, each after as many lines as before.
 * One that has been typed into the text takes the place of the old one.
 */
export function hiddenSplices(block: Block, draft: string): Splice[] {
  const original = body(block).split("\n");
  const lines = draft.split("\n");
  const typed = new Set(hiddenLines(lines).map(({ name }) => name));
  const found = hiddenLines(original);
  const at = new Map<number, string[]>();
  found.forEach(({ line, name }, before) => {
    if (typed.has(name)) return;
    const shown = line - before;
    let n = draft ? Math.min(shown, lines.length) : 0;
    // Not inside a code block that the text has since opened.
    while (n > 0 && fenced(lines, n)) n--;
    // Nor above a marker, which has to stay on the first line.
    if (n === 0 && shown > 0 && markerOf(draft)) n = lines.length;
    at.set(n, [...(at.get(n) ?? []), original[line]]);
  });
  return [...at].map(([n, added]) => {
    if (!draft) return { from: 0, to: 0, insert: added.join("\n"), before: true };
    if (n === lines.length) return { from: draft.length, to: draft.length, insert: `\n${added.join("\n")}`, before: true };
    const from = lines.slice(0, n).reduce((sum, line) => sum + line.length + 1, 0);
    return { from, to: from, insert: `${added.join("\n")}\n`, before: true };
  });
}

/** The whole text of a block whose shown text is now `draft`. */
export function fullText(block: Block, draft: string): string {
  // Untouched text leaves the properties exactly where they were.
  return draft.replace(/\n+$/, "") === shownText(block) ? body(block) : splice(draft, hiddenSplices(block, draft));
}

/** Saves what was edited. */
export const setDraft = (doc: Doc, i: number, draft: string): Doc => setBody(doc, i, fullText(doc.blocks[i], draft));

/** The lines of a block's body that say whether it is collapsed. */
function collapseLines(block: Block): { line: number; value: string }[] {
  const lines = body(block).split("\n");
  return hiddenLines(lines).flatMap(({ line }) => {
    const value = /^collapsed:: *(true|false) *$/.exec(lines[line])?.[1];
    return value ? [{ line, value }] : [];
  });
}

export const isCollapsed = (block: Block): boolean => collapseLines(block).some(({ value }) => value === "true");

export const hasChildren = (depth: number[], i: number): boolean => depth[i + 1] === depth[i] + 1;

/** Which blocks are inside a collapsed one. Those in `revealed` are shown open regardless. */
export function hiddenBlocks(blocks: Block[], revealed?: ReadonlySet<number>): boolean[] {
  const depth = depths(blocks);
  let below = Infinity;
  return blocks.map((block, i) => {
    if (depth[i] > below) return true;
    below = !revealed?.has(i) && hasChildren(depth, i) && isCollapsed(block) ? depth[i] : Infinity;
    return false;
  });
}

/** The blocks that `i` is inside of. */
export function ancestors(blocks: Block[], i: number): number[] {
  const depth = depths(blocks);
  const out: number[] = [];
  for (let n = i - 1, level = depth[i]; n >= 0 && level > 0; n--) {
    if (depth[n] < level) {
      out.push(n);
      level = depth[n];
    }
  }
  return out;
}

/**
 * Adds or removes the `collapsed::` line of a block, touching nothing else. As Logseq does, it goes
 * below the first line and its dates, or above content that has to start on a line of its own.
 */
function withCollapsed(doc: Doc, block: Block, collapsed: boolean): string {
  const end = trailing(block.raw);
  const lines = block.raw.slice(0, block.raw.length - end.length).split(/\r?\n/);
  const prefix = block.indent + (block.bullet ? /^-[ \t]?/.exec(block.raw.slice(block.indent.length))![0] : "");
  const pad = block.indent + (block.bullet ? "  " : "");
  const found = new Set(collapseLines(block).map(({ line }) => line));
  let kept = lines.filter((_, n) => !found.has(n));
  if (found.has(0)) {
    // The bullet moves back to the line below.
    kept = [kept.length ? prefix + kept[0].replace(/^[ \t]*/, "") : prefix.replace(/[ \t]$/, ""), ...kept.slice(1)];
  }
  if (collapsed) {
    const first = kept[0].slice(prefix.length);
    const opens = /```|~~~/.test(first) && first.split(/```|~~~/).length % 2 === 0;
    if (!markerOf(first) && (opens || /^(```|~~~|#\+BEGIN|>|\||\$\$)/i.test(first))) {
      kept = [`${prefix}collapsed:: true`, pad + first, ...kept.slice(1)];
    } else {
      let at = 1;
      while (at < kept.length && /^[ \t]*((SCHEDULED|DEADLINE):|[^\s:]+::( |$))/.test(kept[at])) at++;
      kept.splice(opens ? kept.length : at, 0, `${pad}collapsed:: true`);
    }
  }
  return kept.join(doc.eol) + end;
}

export function setCollapsed(doc: Doc, i: number, collapsed: boolean): Doc {
  const block = doc.blocks[i];
  if (collapsed === isCollapsed(block)) return doc;
  const blocks = [...doc.blocks];
  blocks[i] = withRaw(block, withCollapsed(doc, block, collapsed));
  const next = rebuild(doc.preamble, blocks);
  // Never at the price of changing what the blocks are.
  return next.blocks.length === doc.blocks.length ? next : doc;
}

/** Collapses every block in `[from, end)` that has children, or expands them all. */
export function setAllCollapsed(doc: Doc, collapsed: boolean, from = 0, end = doc.blocks.length): Doc {
  const depth = depths(doc.blocks);
  return doc.blocks.reduce((d, _, i) => (i >= from && i < end && hasChildren(depth, i) ? setCollapsed(d, i, collapsed) : d), doc);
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

/** The indentation for a child of block `i`: that of its children, or else one step as used in the file. */
function childIndent(doc: Doc, i: number): string {
  const depth = depths(doc.blocks);
  if (hasChildren(depth, i)) return doc.blocks[i + 1].indent;
  const parent = depth.findIndex((_, n) => hasChildren(depth, n));
  const unit = parent < 0 ? "" : doc.blocks[parent + 1].indent.slice(doc.blocks[parent].indent.length);
  return doc.blocks[i].indent + (unit || "\t");
}

/** Adds a block as the last child of block `i`. */
export const appendChild = (doc: Doc, i: number, text = ""): Doc =>
  insert(doc, subtreeEnd(depths(doc.blocks), i), childIndent(doc, i), text);

/**
 * Whether going from `before` to `after` changed nothing but block `root` and what is inside it, and left
 * `root` where it was in the tree. This is what a view of that block alone may do.
 */
export function within(before: Doc, after: Doc, root: number): boolean {
  const tail = before.blocks.length - subtreeEnd(depths(before.blocks), root);
  const end = after.blocks.length - tail;
  const same = (from: number, to: number, shift: number) =>
    before.blocks.slice(from, to).every((block, n) => block.raw === after.blocks[from + n + shift]?.raw);
  return (
    end > root &&
    before.preamble === after.preamble &&
    same(0, root, 0) &&
    same(before.blocks.length - tail, before.blocks.length, end - (before.blocks.length - tail)) &&
    before.blocks[root].indent === after.blocks[root].indent &&
    subtreeEnd(depths(after.blocks), root) === end
  );
}

/** Enough to find a block again after its page has changed. */
export interface BlockRef {
  index: number;
  /** The first lines of the block and of those it is inside of, outermost last. */
  path: string[];
}

const heading = (block: Block) => shownText(block).split("\n", 1)[0];

const blockPath = (blocks: Block[], i: number) => [i, ...ancestors(blocks, i)].map((n) => heading(blocks[n]));

export const blockRef = (doc: Doc, index: number): BlockRef => ({ index, path: blockPath(doc.blocks, index) });

/** Where the block is now: the closest one with the same text in the same place in the tree. */
export function findBlock(doc: Doc, { index, path }: BlockRef): number | null {
  const wanted = JSON.stringify(path);
  for (let away = 0; away <= Math.max(index, doc.blocks.length - index); away++) {
    for (const i of [index - away, index + away]) {
      const block = doc.blocks[i];
      if (block && heading(block) === path[0] && JSON.stringify(blockPath(doc.blocks, i)) === wanted) return i;
    }
  }
  return null;
}

export interface Pasted {
  text: string;
  depth: number;
}

/** The blocks in pasted text: those of an outline, or else its paragraphs. Null if it is one block. */
export function pastedBlocks(text: string): Pasted[] | null {
  const clean = text.replace(/\r\n?/g, "\n").replace(/^\s*\n|\s+$/g, "");
  const lines = clean.split("\n");
  let blocks: Pasted[];
  if (lines.some((line, i) => /^[ \t]*-([ \t]|$)/.test(line) && !inFence(lines.slice(0, i).join("\n")))) {
    const doc = parseDoc(clean);
    const depth = depths(doc.blocks);
    blocks = doc.blocks.map((block, i) => ({ text: body(block), depth: depth[i] }));
    if (doc.preamble.trim()) blocks.unshift({ text: doc.preamble.trim(), depth: 0 });
  } else {
    const paragraphs: string[][] = [[]];
    lines.forEach((line, i) => {
      if (line.trim() || inFence(lines.slice(0, i).join("\n"))) paragraphs[paragraphs.length - 1].push(line);
      else if (paragraphs[paragraphs.length - 1].length) paragraphs.push([]);
    });
    blocks = paragraphs.map((p) => ({ text: p.join("\n"), depth: 0 }));
  }
  return blocks.length > 1 ? blocks : null;
}

/**
 * Adds pasted blocks after block `i`, whose text is now `text`, as its first children if it has
 * visible ones. An empty block is replaced. With `asChild` they always become its first children.
 * Returns the index of the last one, or null if they would not be read back as separate blocks.
 */
export function paste(
  doc: Doc,
  i: number,
  text: string,
  pasted: Pasted[],
  asChild = false,
): { doc: Doc; index: number } | null {
  const kept = setBody(doc, i, text);
  if (kept.blocks.length !== doc.blocks.length) return null;
  const block = kept.blocks[i];
  const depth = depths(kept.blocks);
  const end = subtreeEnd(depth, i);
  const children = asChild || (end > i + 1 && !isCollapsed(block));
  const replace = !asChild && !text.trim() && end === i + 1;
  const parent = depth.findIndex((_, n) => hasChildren(depth, n));
  const unit = parent < 0 ? "\t" : kept.blocks[parent + 1].indent.slice(kept.blocks[parent].indent.length) || "\t";
  const base = children ? childIndent(kept, i) : block.indent;
  const added: Block[] = pasted.map(({ text, depth }) => {
    const indent = base + unit.repeat(depth);
    return { raw: format(text, indent, true, kept.eol) + kept.eol, indent, bullet: true, refs: [] };
  });

  const at = replace ? i : children ? i + 1 : end;
  const blocks = [...kept.blocks];
  const previous = blocks[at - 1];
  if (previous && !previous.raw.endsWith("\n")) blocks[at - 1] = withRaw(previous, previous.raw + kept.eol);
  blocks.splice(at, replace ? 1 : 0, ...added);
  const preamble = at === 0 && kept.preamble && !kept.preamble.endsWith("\n") ? kept.preamble + kept.eol : kept.preamble;
  const next = rebuild(preamble, blocks);
  if (next.blocks.length !== blocks.length) return null;
  return { doc: next, index: at + added.length - 1 };
}

const links = (ast: unknown, text: string): number => {
  if (Array.isArray(ast)) {
    if (ast[0] === "Link" && ast[1]?.full_text === text) return 1;
    return ast.reduce((sum, child) => sum + links(child, text), 0);
  }
  if (ast && typeof ast === "object") return links(Object.values(ast), text);
  return 0;
};

/**
 * Removes the `nth` link written as `link` from block `i`, and its line if that is left blank. Nothing
 * else changes. Returns null if there is no such link, or if removing it would change the blocks.
 */
export function removeLink(doc: Doc, i: number, link: string, nth: number): Doc | null {
  const block = doc.blocks[i];
  const count = (raw: string) => links(parse(raw), link);
  const total = count(block.raw);
  let seen = 0;
  for (let at = block.raw.indexOf(link); at >= 0; at = block.raw.indexOf(link, at + 1)) {
    let from = at;
    let to = at + link.length;
    // The same text in code is not a link, and removing it leaves their number as it was.
    if (count(block.raw.slice(0, from) + block.raw.slice(to)) >= total || seen++ !== nth) continue;
    const start = block.raw.lastIndexOf("\n", at) + 1;
    const end = /\r?\n|$/.exec(block.raw.slice(to))!;
    if (start > 0 && !block.raw.slice(start, from).trim() && !block.raw.slice(to, to + end.index).trim()) {
      if (end[0]) {
        from = start;
        to += end.index + end[0].length;
      } else {
        from = start - (block.raw[start - 2] === "\r" ? 2 : 1);
        to = block.raw.length;
      }
    }
    const blocks = [...doc.blocks];
    blocks[i] = withRaw(block, block.raw.slice(0, from) + block.raw.slice(to));
    const next = rebuild(doc.preamble, blocks);
    return next.blocks.length === doc.blocks.length ? next : null;
  }
  return null;
}

/** Whether references may point to the block. */
export const hasId = (block: Block) => hiddenLines(body(block).split("\n")).some(({ name }) => name === "id");

/** Both ids may be referenced, and a joined block can only keep one. */
export const idsClash = (doc: Doc, i: number, j: number): boolean => hasId(doc.blocks[i]) && hasId(doc.blocks[j]);

/** Text put right after one of these would no longer end it. */
const closing = /^[ \t]*(```|~~~|\$\$|#\+END|\|)|(```|~~~)[ \t]*$/i;

/**
 * Backspace and Delete: joins block `j` into `i`, the visible one before it. As in Logseq, a block
 * with children only joins a sibling without any, which gets them. Properties and dates of both are
 * kept. Returns where the two texts meet, or null if they cannot be joined.
 */
export function join(doc: Doc, i: number, j: number): { doc: Doc; cursor: number } | null {
  const depth = depths(doc.blocks);
  const first = doc.blocks[i];
  const second = doc.blocks[j];
  if (!first?.bullet || !second?.bullet || idsClash(doc, i, j)) return null;
  if (hasChildren(depth, j) && (j !== i + 1 || depth[i] !== depth[j])) return null;

  // The joined block is collapsed as the one whose children it has was.
  const open = (block: Block, keep: boolean) => {
    const lines = body(block).split("\n");
    const dropped = new Set(keep ? [] : hiddenLines(lines).flatMap(({ line, name }) => (name === "collapsed" ? [line] : [])));
    return lines.filter((_, n) => !dropped.has(n));
  };
  const a = open(first, hasChildren(depth, i));
  const b = open(second, hasChildren(depth, j));

  const last = metadata(a.join("\n")).lastIndexOf(false);
  let lines: string[];
  let cursor = 0;
  if (metadata(b.join("\n"))[0]) lines = [...a, ...b];
  else if (last < 0) lines = [b[0], ...a, ...b.slice(1)];
  else {
    const apart = !!b[0] && closing.test(a[last]);
    // An image that touches the word before it is read as a link.
    const space = !apart && b[0].startsWith("![") && /\S$/.test(a[last]) ? " " : "";
    const end = apart ? [a[last], b[0]] : [a[last] + space + b[0]];
    lines = [...a.slice(0, last), ...end, ...a.slice(last + 1), ...b.slice(1)];
    const head = a.slice(0, last + 1);
    const hidden = new Set(hiddenLines(head).map(({ line }) => line));
    cursor = head.filter((_, n) => !hidden.has(n)).join("\n").length + (apart ? 1 : 0);
  }

  const blocks = [...doc.blocks];
  const text = lines.join("\n").replace(/\n+$/, "");
  blocks[i] = withRaw(first, format(text, first.indent, true, doc.eol) + trailing((j === i + 1 ? second : first).raw));
  blocks.splice(j, 1);
  const next = rebuild(doc.preamble, blocks);
  return next.blocks.length === blocks.length ? { doc: next, cursor } : null;
}

export const append = (doc: Doc, text = ""): Doc => insert(doc, doc.blocks.length, "", text);

/**
 * Enter: splits block `i` at `cursor` of `text`. With `asChild` the new block becomes its first child.
 * Returns the index of the new block.
 */
export function split(doc: Doc, i: number, text: string, cursor: number, asChild = false): { doc: Doc; index: number } {
  const block = doc.blocks[i];
  // At the very start, an empty block goes above and block `i` stays as it is, properties included.
  if (!text.slice(0, cursor).trim() && text.slice(cursor).trim()) {
    const kept = setBody(doc, i, text);
    if (asChild) return { doc: insert(kept, i + 1, childIndent(kept, i), ""), index: i + 1 };
    return { doc: insert(kept, i, block.indent, ""), index: i + 1 };
  }

  // Properties, dates and the logbook stay with the block they describe.
  const stays = metadata(text).slice(text.slice(0, cursor).split("\n").length - 1);
  const rest = text.slice(cursor).split("\n");
  const moved = rest.filter((_, n) => n === 0 || !stays[n]).join("\n").replace(/^\n+|\n+$/g, "");
  const kept = [text.slice(0, cursor).replace(/\n+$/, ""), ...rest.filter((_, n) => n > 0 && stays[n])].join("\n");

  const depth = depths(doc.blocks);
  const end = subtreeEnd(depth, i);
  const blocks = [...doc.blocks];
  // The new block must not disappear into a collapsed one, so it goes after its children.
  if (!asChild && end > i + 1 && isCollapsed(block)) {
    blocks[i] = withRaw(block, format(kept, block.indent, block.bullet, doc.eol) + (trailing(block.raw) || doc.eol));
    return { doc: insert({ ...doc, blocks }, end, block.indent, moved), index: end };
  }
  const indent = asChild ? childIndent(doc, i) : doc.blocks[end > i + 1 ? i + 1 : i].indent;
  // Both halves are written in one step: parsing in between could move the block boundaries.
  const raw =
    format(kept, block.indent, block.bullet, doc.eol) +
    doc.eol +
    format(moved, indent, true, doc.eol) +
    (trailing(block.raw) || doc.eol);
  blocks[i] = withRaw(block, raw);
  return { doc: rebuild(doc.preamble, blocks), index: i + 1 };
}

export const removeRange = (doc: Doc, from: number, end: number): Doc =>
  rebuild(doc.preamble, [...doc.blocks.slice(0, from), ...doc.blocks.slice(end)]);

/** The blocks as a Markdown outline for the clipboard. As in Logseq, their ids stay behind. */
export function outlineText(doc: Doc, from: number, end: number): string {
  const depth = depths(doc.blocks);
  const top = Math.min(...depth.slice(from, end));
  return doc.blocks
    .slice(from, end)
    .map((block, i) => {
      const text = body(block)
        .split("\n")
        .filter((line) => !/^id:: /.test(line))
        .join("\n");
      return format(text, "\t".repeat(depth[from + i] - top), true, "\n");
    })
    .join("\n");
}

export function remove(doc: Doc, i: number): Doc {
  return rebuild(doc.preamble, doc.blocks.filter((_, n) => n !== i));
}

/** Gives blocks `[i, end)`, a block and its children, the indentation of `indent` instead of its own. */
function shifted(blocks: Block[], i: number, end: number, indent: string): Block[] {
  const old = blocks[i].indent;
  return blocks.map((block, n) => {
    if (n < i || n >= end) return block;
    const raw = block.raw.replace(/^.*$/gm, (line) => (line.startsWith(old) && line.trim() ? indent + line.slice(old.length) : line));
    return withRaw(block, raw);
  });
}

const reindent = (doc: Doc, i: number, end: number, indent: string): Doc =>
  rebuild(doc.preamble, shifted(doc.blocks, i, end, indent));

export function indent(doc: Doc, i: number): Doc {
  const depth = depths(doc.blocks);
  let sibling = i - 1;
  while (sibling >= 0 && depth[sibling] > depth[i]) sibling--;
  if (sibling < 0 || depth[sibling] !== depth[i]) return doc;
  const child = sibling + 1 < i ? doc.blocks[sibling + 1].indent : doc.blocks[sibling].indent + "\t";
  const next = reindent(doc, i, subtreeEnd(depth, i), child);
  // Logseq opens a collapsed block that gets a new child.
  return next === doc ? doc : setCollapsed(next, sibling, false);
}

export function outdent(doc: Doc, i: number): Doc {
  const depth = depths(doc.blocks);
  if (depth[i] === 0) return doc;
  let parent = i - 1;
  while (depth[parent] >= depth[i]) parent--;
  const end = subtreeEnd(depth, i);
  const next = reindent(doc, i, end, doc.blocks[parent].indent);
  // Blocks that became its children by this must stay visible.
  return subtreeEnd(depths(next.blocks), i) > end ? setCollapsed(next, i, false) : next;
}

/** The blocks in `[from, end)` that are not inside another one there. */
function topLevel(depth: number[], from: number, end: number): number[] {
  const out: number[] = [];
  for (let i = from; i < end; i = subtreeEnd(depth, i)) out.push(i);
  return out;
}

/** Tab on a selection. Nothing happens unless every block has one above it to go into. */
export function indentRange(doc: Doc, from: number, end: number): Doc {
  const depth = depths(doc.blocks);
  const tops = topLevel(depth, from, end);
  const parents = new Set<number>();
  let blocks = doc.blocks;
  for (const i of tops) {
    let sibling = i - 1;
    while (sibling >= 0 && (depth[sibling] > depth[i] || tops.includes(sibling))) sibling--;
    if (sibling < 0 || depth[sibling] !== depth[i]) return doc;
    parents.add(sibling);
    const child = hasChildren(depth, sibling) ? doc.blocks[sibling + 1].indent : doc.blocks[sibling].indent + "\t";
    blocks = shifted(blocks, i, subtreeEnd(depth, i), child);
  }
  const next = rebuild(doc.preamble, blocks);
  if (next.blocks.length !== doc.blocks.length) return doc;
  return [...parents].reduce((d, i) => setCollapsed(d, i, false), next);
}

/** Shift+Tab on a selection. Nothing happens if a block is at the top already. */
export function outdentRange(doc: Doc, from: number, end: number): Doc {
  const depth = depths(doc.blocks);
  const tops = topLevel(depth, from, end);
  if (tops.some((i) => depth[i] === 0)) return doc;
  let blocks = doc.blocks;
  for (const i of tops) {
    blocks = shifted(blocks, i, subtreeEnd(depth, i), doc.blocks[ancestors(doc.blocks, i)[0]].indent);
  }
  const next = rebuild(doc.preamble, blocks);
  if (next.blocks.length !== doc.blocks.length) return doc;
  const last = tops[tops.length - 1];
  return subtreeEnd(depths(next.blocks), last) > subtreeEnd(depth, last) ? setCollapsed(next, last, false) : next;
}

// Where blocks go follows move-blocks-up-down in Logseq OG (github.com/logseq/og, AGPL-3.0):
// src/main/frontend/modules/outliner/core.cljs. Modified in 2027.
/**
 * Moves the sibling blocks in `[from, end)`, with their children, past the sibling above or below.
 * From the edge of their parent they go into the parent before or after it. Returns where they are
 * now, or null if they cannot move.
 */
export function moveRange(doc: Doc, from: number, end: number, by: -1 | 1): { doc: Doc; from: number } | null {
  const depth = depths(doc.blocks);
  const level = depth[from];
  const tops = topLevel(depth, from, end);
  if (tops.some((i) => depth[i] !== level)) return null;
  end = subtreeEnd(depth, tops[tops.length - 1]);

  // The blocks in `[start, middle)` and `[middle, stop)` change places. `into` is a new parent.
  let start = from;
  let middle = from;
  let stop = end;
  let into: number | null = null;
  if (by < 0) {
    let above = from - 1;
    while (above >= 0 && depth[above] > level) above--;
    if (above < 0) return null;
    start = above;
    if (depth[above] < level) {
      into = above - 1;
      while (into >= 0 && depth[into] > depth[above]) into--;
      if (into < 0 || depth[into] !== depth[above]) return null;
    }
  } else if (depth[end] === level) {
    middle = end;
    stop = subtreeEnd(depth, end);
  } else {
    const parent = ancestors(doc.blocks, from)[0];
    if (parent === undefined || depth[end] !== depth[parent]) return null;
    middle = end;
    stop = end + 1;
    into = end;
  }

  let blocks = doc.blocks;
  if (into !== null) {
    const child = hasChildren(depth, into) ? doc.blocks[into + 1].indent : doc.blocks[into].indent + "\t";
    for (const i of tops) blocks = shifted(blocks, i, subtreeEnd(depth, i), child);
  }
  const ended = doc.blocks[doc.blocks.length - 1].raw.endsWith("\n");
  blocks = [
    ...blocks.slice(0, start),
    ...blocks.slice(middle === from && by < 0 ? from : middle, by < 0 ? end : stop),
    ...blocks.slice(start, by < 0 ? from : middle),
    ...blocks.slice(by < 0 ? end : stop),
  ].map((block) => (block.raw.endsWith("\n") ? block : withRaw(block, block.raw + doc.eol)));
  if (!ended) {
    const last = blocks[blocks.length - 1];
    blocks[blocks.length - 1] = withRaw(last, last.raw.replace(/\r?\n$/, ""));
  }
  let next = rebuild(doc.preamble, blocks);
  if (next.blocks.length !== doc.blocks.length) return null;
  const now = by < 0 ? start : start + (stop - middle);
  // The new parent is above them, and must not hide them.
  if (into !== null) next = setCollapsed(next, by < 0 ? into : start, false);
  return { doc: next, from: now };
}
