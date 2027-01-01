import type { Splice } from "./tasks";

// As `mldoc` reads them: either kind of fence closes the other, and a fence can be quoted.
const fence = /^[ \t]*(?:>[ \t]*)*(?:```|~~~)/;

export const hasFence = (text: string): boolean => text.split("\n").some((line) => fence.test(line));

export const inFence = (text: string): boolean => text.split("\n").filter((line) => fence.test(line)).length % 2 === 1;

const unit = "  ";

/** Tab and Shift+Tab on lines of code. Null if the selection does not start on one. */
export function indentCode(text: string, from: number, to: number, back: boolean): Splice[] | null {
  const first = text.lastIndexOf("\n", from - 1) + 1;
  // `lastIndexOf` treats a negative position as 0, which would find a newline at the very start.
  const start = from ? first : 0;
  if (!inFence(text.slice(0, start)) || fence.test(text.slice(start).split("\n", 1)[0])) return null;
  if (!back && from === to) return [{ from, to, insert: unit }];
  const splices: Splice[] = [];
  let at = start;
  for (const line of text.slice(start).split("\n")) {
    // A selection ending at the start of a line does not include it.
    if ((at > start && at >= to) || fence.test(line)) break;
    if (back) {
      const spaces = /^(?:\t| {1,2})?/.exec(line)![0].length;
      if (spaces) splices.push({ from: at, to: at + spaces, insert: "" });
    } else if (line) splices.push({ from: at, to: at, insert: unit });
    at += line.length + 1;
  }
  return splices;
}
