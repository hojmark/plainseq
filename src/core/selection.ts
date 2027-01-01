// How blocks are selected follows Logseq OG (github.com/logseq/og, AGPL-3.0):
// src/main/frontend/handler/editor.cljs. Modified in 2027.
import { ancestors, depths, subtreeEnd, type Block } from "./outline";

/** From the block where selecting began to the one it has reached. */
export interface Span {
  anchor: number;
  head: number;
}

/** The selected blocks, as `[from, end)`. Children come along with their parent. */
export function range(blocks: Block[], { anchor, head }: Span): [number, number] {
  const depth = depths(blocks);
  const from = Math.min(anchor, head);
  let end = from;
  for (let i = from; i <= Math.max(anchor, head); i++) end = Math.max(end, subtreeEnd(depth, i));
  return [from, end];
}

/** The next block up or down that is visible, or null at the end of the page. */
export function step(hidden: boolean[], from: number, by: -1 | 1): number | null {
  let to = from + by;
  while (hidden[to]) to += by;
  return to >= 0 && to < hidden.length ? to : null;
}

/** Shift+Up and Shift+Down: grows the selection in one direction, or shrinks it from the other. */
export function extend(blocks: Block[], hidden: boolean[], span: Span, by: -1 | 1): Span {
  const [from, end] = range(blocks, span);
  const shrinking = by > 0 ? span.head < span.anchor : span.head > span.anchor;
  if (!shrinking) {
    // Past the children that are selected already.
    const head = step(hidden, by > 0 ? end - 1 : from, by);
    return head === null ? span : { ...span, head };
  }
  let head: number | null = span.head;
  while (head !== null && head !== span.anchor) {
    head = step(hidden, head, by);
    if (head === null) break;
    const next = range(blocks, { ...span, head });
    if (next[0] !== from || next[1] !== end) break;
  }
  return { ...span, head: head ?? span.anchor };
}

/** Ctrl+A on a selection: the parent of it, and from the top level everything. */
export function widen(blocks: Block[], span: Span): Span {
  const parent = ancestors(blocks, range(blocks, span)[0])[0];
  if (parent !== undefined) return { anchor: parent, head: parent };
  return { anchor: 0, head: blocks.length - 1 };
}
