// Text editing commands, ported from Logseq (github.com/logseq/og, AGPL-3.0):
// src/main/frontend/handler/editor.cljs, util.cljc, util/cursor.cljs and config.cljs. Modified in 2027.

import { inFence } from "./fence";

/** The text of the editor and its selection. */
export interface Selection {
  text: string;
  start: number;
  end: number;
}

const replace = (text: string, from: number, to: number, insert: string) =>
  text.slice(0, from) + insert + text.slice(to);

const caret = (text: string, at: number): Selection => ({ text, start: at, end: at });

/** Spaces around a selection stay outside the markup, which would otherwise not be read as such. */
function trimmed({ text, start, end }: Selection): [number, number] {
  const selected = text.slice(start, end);
  if (!selected.trim()) return [start, end];
  return [start + selected.length - selected.trimStart().length, end - (selected.length - selected.trimEnd().length)];
}

/** Wraps the selection in `mark`, or unwraps it if it already is. */
export function toggleFormat(state: Selection, mark: string): Selection {
  const { text } = state;
  const [start, end] = trimmed(state);
  const size = mark.length;
  const selected = text.slice(start, end);
  if (text.slice(Math.max(start - size, 0), start) === mark && text.slice(end, end + size) === mark) {
    return { text: replace(text, start - size, end + size, selected), start: start - size, end: end - size };
  }
  const next = replace(text, start, end, mark + selected + mark);
  return selected ? caret(next, end + size) : caret(next, start + size);
}

export function insertLink(state: Selection): Selection {
  const { text } = state;
  const [start, end] = trimmed(state);
  const selected = text.slice(start, end);
  const isUrl = /^(https?:\/\/|mailto:)\S+$/.test(selected);
  const link = isUrl ? `[](${selected})` : `[${selected}]()`;
  return caret(replace(text, start, end, link), start + (isUrl || !selected ? 1 : selected.length + 3));
}

/** Keeps the properties Logseq does not show in its editor, so that references to the block survive. */
/**
 * Pasting an address onto selected text, or text onto a selected address, makes a link of the two,
 * as in Logseq. Null if the paste should replace the selection as usual.
 */
export function pasteLink({ text, start, end }: Selection, pasted: string): Selection | null {
  const isAddress = (s: string) => /^https?:\/\/[^\s<>]+$/i.test(s);
  const [, lead, selected, trail] = /^(\s*)([\s\S]*?)(\s*)$/.exec(text.slice(start, end))!;
  const other = pasted.trim();
  if (!selected || !other || /[[\]\n]/.test(selected + other) || isAddress(selected) === isAddress(other)) return null;
  const before = text.slice(0, start);
  // Already inside a link, whose label or address is being replaced.
  if (/\]\([^)\s]*$/.test(before) || (/\[[^\]\n]*$/.test(before) && /^[^[\n]*\]\(/.test(text.slice(end)))) return null;
  const [label, address] = isAddress(other) ? [selected, other] : [other, selected];
  const link = `${lead}[${label}](${address.replace(/[()]/g, (c) => (c === "(" ? "%28" : "%29"))})${trail}`;
  const at = start + link.length;
  return { text: before + link + text.slice(end), start: at, end: at };
}

export function clearBlock({ text }: Selection): Selection {
  const kept = text.split("\n").filter((line) => /^\s*(id|collapsed)::/.test(line));
  return caret(kept.length ? `\n${kept.join("\n")}` : "", 0);
}

export function killLineBefore({ text, start }: Selection): Selection {
  const from = start ? text.lastIndexOf("\n", start - 1) + 1 : 0;
  return caret(replace(text, from, start, ""), from);
}

const lineEnd = (text: string, at: number) => {
  const newline = text.indexOf("\n", at);
  return newline < 0 ? text.length : newline;
};

export const killLineAfter = ({ text, start }: Selection): Selection =>
  caret(replace(text, start, lineEnd(text, start), ""), start);

const space = (char: string | undefined) => char === " " || char === "\n";

function nextWord(text: string, at: number): [number, number] {
  let from = at;
  while (space(text[from])) from++;
  let to = from;
  while (to < text.length && !space(text[to])) to++;
  return [from, to];
}

function previousWord(text: string, at: number): number {
  let from = at - 1;
  while (from > 0 && !space(text[from])) from--;
  if (from <= 0) return 0;
  while (from >= 0 && space(text[from])) from--;
  return from + 1;
}

export const forwardWord = ({ text, start }: Selection): Selection => caret(text, nextWord(text, start)[1]);

export const backwardWord = ({ text, start }: Selection): Selection => caret(text, previousWord(text, start));

export function forwardKillWord({ text, start }: Selection): Selection {
  const [from, to] = nextWord(text, start);
  return caret(replace(text, from, to + 1, ""), from);
}

export function backwardKillWord({ text, start }: Selection): Selection {
  const from = previousWord(text, start);
  return caret(replace(text, from, start, ""), from);
}

export const beginningOfBlock = ({ text }: Selection): Selection => caret(text, 0);

export const endOfBlock = ({ text }: Selection): Selection => caret(text, text.length);

/** The position a line up or down in the same column, or null on the first or last line. */
export function lineMove(text: string, at: number, by: -1 | 1): number | null {
  const start = at ? text.lastIndexOf("\n", at - 1) + 1 : 0;
  const end = lineEnd(text, at);
  if (by < 0 ? start === 0 : end === text.length) return null;
  const column = at - start;
  // `lastIndexOf` treats a negative position as 0, which would find a newline at the very start.
  const from = by > 0 ? end + 1 : start === 1 ? 0 : text.lastIndexOf("\n", start - 2) + 1;
  return Math.min(from + column, lineEnd(text, from));
}

export type Target = { page: string } | { url: string };

/** The link or tag the cursor is in, or else the closest one. */
export function linkAt(text: string, at: number): Target | null {
  const pattern =
    /\[[^[\]]*\]\((\[\[[^[\]]+\]\]|[^()\s]+)\)|#?\[\[([^[\]]+)\]\]|(?<=^|\s)#([^\s#[\](),;"]*[^\s#[\](),;".!?:'])|(?:https?:\/\/|mailto:)[^\s()<>\]]+/g;
  let best: { distance: number; target: Target } | null = null;
  for (const match of text.matchAll(pattern)) {
    const [whole, destination, page, tag] = match;
    const end = match.index + whole.length;
    const distance = Math.max(match.index - at, at - end, 0);
    let target: Target;
    if (destination) {
      const linked = /^\[\[(.*)\]\]$/.exec(destination)?.[1];
      if (linked) target = { page: linked };
      else if (/^(https?:|mailto:)/.test(destination)) target = { url: destination };
      else continue;
    } else if (page || tag) target = { page: page ?? tag };
    else target = { url: whole.replace(/[.,;:!?]+$/, "") };
    if (!best || distance < best.distance) best = { distance, target };
  }
  return best?.target ?? null;
}

/** A page link or tag that is being typed. */
export interface Completion {
  query: string;
  /** Where the part to replace begins: after the `[[`, or at the `#`. */
  from: number;
  tag: boolean;
}

export function completion(text: string, at: number): Completion | null {
  const before = text.slice(0, at);
  const line = before.slice(before.lastIndexOf("\n") + 1);
  // Neither is a link in code.
  if (inFence(before) || (line.split("`").length - 1) % 2) return null;
  const link = /\[\[([^[\]]*)$/.exec(line);
  if (link) return { query: link[1], from: at - link[1].length, tag: false };
  const tag = /(?:^|\s)#([^\s#[\](),;"]+)$/.exec(line);
  return tag ? { query: tag[1], from: at - tag[1].length - 1, tag: true } : null;
}

export function complete(text: string, at: number, { from, tag }: Completion, title: string): Selection {
  const plain = /^[^\s#[\](),;"]*[^\s#[\](),;".!?:']$/.test(title);
  const insert = !tag ? `${title}]]` : plain ? `#${title}` : `#[[${title}]]`;
  const rest = !tag && text.startsWith("]]", at) ? at + 2 : at;
  return caret(replace(text, from, rest, insert), from + insert.length);
}

const pairs: Record<string, string> = {
  "[": "]", "{": "}", "(": ")", "`": "`", "~": "~", "*": "*", _: "_", "^": "^", "=": "=", "/": "/", "+": "+",
};
const closers = new Set(Object.values(pairs).filter((c) => c !== "`"));
/** Only paired around a selection, as on their own they are too common. */
const aroundOnly = new Set(["*", "^", "_", "=", "+", "/"]);

/**
 * What typing `char` does beyond inserting it, or null for nothing. `suggesting` is set while pages are
 * being offered, when no new pairs are made.
 */
export function autopair({ text, start, end }: Selection, char: string, suggesting: boolean): Selection | null {
  const selected = text.slice(start, end);
  const previous = text[start - 1];
  const next = text[start];
  const wrap = (open: string, close: string): Selection => {
    const at = start + open.length + selected.length;
    return caret(replace(text, start, end, open + selected + close), at);
  };
  // Typing the closing half that is there already steps over it.
  if (!selected && closers.has(char) && next === char) return caret(text, start + 1);
  // Unlike in Logseq, nothing is paired where it would spoil the fence that closes a code block.
  if (!selected && (char === "`" || char === "~") && inFence(text.slice(0, start))) {
    return next === char ? caret(text, start + 1) : null;
  }
  if (aroundOnly.has(char) && !selected) {
    // `^^` for highlighting is the exception.
    return char === "^" && previous === "^" && next !== "^" ? wrap("^", "^^") : null;
  }
  if (suggesting) return null;
  if (char === "$") return !selected && previous === "$" && next !== "$" ? wrap("$", "$$") : null;
  if (!(char in pairs)) return null;
  if (char === "(" && !selected && !(!previous || " \n](".includes(previous))) return null;
  if (char === "`" && !selected && next === "`" && previous !== "`") return caret(text, start + 1);
  return wrap(char, pairs[char]);
}

/** Backspace between the halves of a pair removes both. Null anywhere else. */
export function deletePair({ text, start, end }: Selection): Selection | null {
  const closer = { ...pairs, $: "$", ":": ":" }[text[start - 1]];
  if (start !== end || !closer || text[start] !== closer) return null;
  return caret(replace(text, start - 1, start + 1, ""), start - 1);
}
