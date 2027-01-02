export interface Line {
  /** "-" is only in the first text, "+" only in the second. */
  mark: " " | "-" | "+";
  text: string;
}

/** Beyond this many pairs of lines, what differs is shown as replaced as a whole. */
const limit = 4_000_000;

const lines = (text: string) => text.replace(/\r?\n$/, "").split(/\r?\n/);

export function diffLines(from: string, to: string): Line[] {
  const a = lines(from);
  const b = lines(to);
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let end = 0;
  while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
  const same = (text: string): Line => ({ mark: " ", text });
  return [...a.slice(0, start).map(same), ...middle(a.slice(start, a.length - end), b.slice(start, b.length - end)), ...a.slice(a.length - end).map(same)];
}

function middle(a: string[], b: string[]): Line[] {
  const width = b.length + 1;
  // The length of the longest common subsequence of what follows each pair of lines.
  const common = a.length * b.length > limit ? null : new Uint32Array((a.length + 1) * width);
  if (common) {
    for (let i = a.length - 1; i >= 0; i--) {
      for (let j = b.length - 1; j >= 0; j--) {
        common[i * width + j] = a[i] === b[j] ? common[(i + 1) * width + j + 1] + 1 : Math.max(common[(i + 1) * width + j], common[i * width + j + 1]);
      }
    }
  }
  const result: Line[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (common && i < a.length && j < b.length && a[i] === b[j]) {
      result.push({ mark: " ", text: a[i++] });
      j++;
    } else if (i < a.length && (j === b.length || !common || common[(i + 1) * width + j] >= common[i * width + j + 1])) {
      result.push({ mark: "-", text: a[i++] });
    } else {
      result.push({ mark: "+", text: b[j++] });
    }
  }
  return result;
}

/** The changes with a few lines around them, and null for each stretch left out. */
export function hunks(diff: Line[], context = 3): (Line | null)[] {
  const keep = new Set<number>();
  diff.forEach((line, i) => {
    if (line.mark === " ") return;
    for (let j = i - context; j <= i + context; j++) keep.add(j);
  });
  const result: (Line | null)[] = [];
  diff.forEach((line, i) => {
    if (keep.has(i)) result.push(line);
    else if (!i || keep.has(i - 1)) result.push(null);
  });
  return result;
}
