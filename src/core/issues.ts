import { blockId, type Doc } from "./outline";

export interface Issue {
  kind: "unreadable" | "name" | "conflict" | "id" | "asset";
  path: string;
  /** What is wrong with this file. */
  detail: string;
  /** The line in the file, from 1. */
  line?: number;
  /** The page to open, and the block in it. Null where the file is not what is shown for any page. */
  page: { title: string; block?: number } | null;
}

export interface Note {
  path: string;
  title: string;
  /** Whether this is the file shown for its title. */
  shown: boolean;
  doc: Doc;
}

/** The copies that Syncthing, Dropbox and Nextcloud keep of a file changed in two places. */
export const conflictCopy = /\.sync-conflict-|conflicted copy|_conflict-\d{8}/i;

/** What in a graph's files is likely not as intended. Nothing here changes them. */
export function findIssues(notes: Note[], unread: readonly string[], key: (title: string) => string): Issue[] {
  const issues: Issue[] = unread.map((path) => ({
    kind: "unreadable",
    path,
    detail: "Could not be read, so it is missing from the app",
    page: null,
  }));
  const titles = new Map<string, Note[]>();
  const ids = new Map<string, { note: Note; block: number; line: number }[]>();
  for (const note of [...notes].sort((a, b) => a.path.localeCompare(b.path))) {
    const page = note.shown ? { title: note.title } : null;
    if (conflictCopy.test(note.path)) {
      // A copy repeats the names and ids of its original, which is not worth saying as well.
      issues.push({ kind: "conflict", path: note.path, detail: "A copy kept by sync, which may hold changes the original lacks", page });
      continue;
    }
    titles.set(key(note.title), [...(titles.get(key(note.title)) ?? []), note]);
    let line = note.doc.preamble.split("\n").length;
    note.doc.blocks.forEach((block, i) => {
      const found = blockId(block);
      if (found) ids.set(found.id, [...(ids.get(found.id) ?? []), { note, block: i, line: line + found.line }]);
      line += block.raw.split("\n").length - 1;
    });
  }
  for (const same of titles.values()) {
    if (same.length < 2) continue;
    for (const note of same) {
      const others = same.filter((n) => n !== note).map((n) => n.path);
      issues.push({
        kind: "name",
        path: note.path,
        detail: `${note.shown ? "Shown" : "Hidden"} as “${note.title}”, a name it shares with ${others.join(", ")}`,
        page: note.shown ? { title: note.title } : null,
      });
    }
  }
  for (const [id, uses] of ids) {
    if (uses.length < 2) continue;
    for (const { note, block, line } of uses) {
      issues.push({
        kind: "id",
        path: note.path,
        line,
        detail: `id:: ${id} is on ${uses.length} blocks`,
        page: note.shown ? { title: note.title, block } : null,
      });
    }
  }
  return issues;
}
