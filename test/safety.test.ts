import { describe, expect, it } from "vitest";
import { ednGet, ednSet } from "../src/core/edn";
import { Graph, key } from "../src/core/graph";
import { readConfig } from "../src/core/names";
import { append, body, changeTask, depths, indent, outdent, parseDoc, paste, pastedBlocks, remove, removeLink, serialize, setBody, split, hasChildren, isCollapsed, setAllCollapsed, setCollapsed, type Doc, outlineText, removeRange, subtreeEnd, join, setDraft, shownText, fullText, indentRange, outdentRange, moveRange, appendChild, within, blockRef, findBlock } from "../src/core/outline";
import { ConflictError, MemoryStorage } from "../src/core/storage";
import { parse, refs } from "../src/core/parse";
import { propertyRename, renameProperty, renameRefs, setTitle } from "../src/core/rename";
import { fixtures } from "./fixtures";

const raws = (doc: Doc) => doc.blocks.map((b) => b.raw);
const before = (doc: Doc, i: number) => doc.preamble + raws(doc).slice(0, i).join("");
const after = (doc: Doc, i: number) => raws(doc).slice(i + 1).join("");

/** Everything outside block `i` must be identical. Returns what replaced the block. */
function replaced(doc: Doc, next: Doc, i: number): string {
  const text = serialize(next);
  const head = before(doc, i);
  const tail = after(doc, i);
  expect(text.slice(0, head.length)).toBe(head);
  expect(text.slice(text.length - tail.length)).toBe(tail);
  return text.slice(head.length, text.length - tail.length);
}

const lines = (text: string) => text.split(/(?<=\n)/);
const content = (text: string) => lines(text).map((line) => line.replace(/^[ \t]+/, ""));

describe.each(Object.entries(fixtures))("%s", (_, text) => {
  const doc = parseDoc(text);
  const depth = depths(doc.blocks);
  const each = doc.blocks.map((_, i) => i);

  it("is read without altering it", () => {
    expect(serialize(doc)).toBe(text);
    expect(doc.blocks.length).toBeGreaterThan(0);
  });

  it.each(each)("editing block %i changes nothing else", (i) => {
    const next = setBody(doc, i, `${body(doc.blocks[i])} changed`);
    expect(replaced(doc, next, i)).toContain("changed");
    expect(next.blocks.length).toBe(doc.blocks.length);
  });

  it.each(each)("editing block %i and back restores the file", (i) => {
    const original = body(doc.blocks[i]);
    const restored = serialize(setBody(setBody(doc, i, `${original} changed`), i, original));
    // Trailing spaces on the edited block's lines may be dropped.
    const trim = (s: string) => s.replace(/[ \t]+(?=\r?$)/gm, "");
    expect(trim(restored)).toBe(trim(text));
  });

  it.each(each)("collapsing block %i adds one line, and expanding it restores the file", (i) => {
    const open = setCollapsed(doc, i, false);
    const next = setCollapsed(open, i, true);
    expect(isCollapsed(next.blocks[i])).toBe(true);
    expect(next.blocks.length).toBe(doc.blocks.length);
    expect(lines(replaced(open, next, i)).length).toBe(lines(open.blocks[i].raw).length + 1);
    expect(serialize(setCollapsed(next, i, false))).toBe(serialize(open));
    if (!isCollapsed(doc.blocks[i])) expect(serialize(open)).toBe(text);
  });

  it.each(each)("pasting after block %i only inserts", (i) => {
    const result = paste(doc, i, body(doc.blocks[i]), [{ text: "p1", depth: 0 }, { text: "p2", depth: 1 }]);
    // Refused when the file would be read differently.
    if (!result) return;
    const out = serialize(result.doc);
    const inserted = out.split(/(?<=\n)/).filter((line) => /- p[12]/.test(line)).join("");
    // An empty block without children makes way for the pasted ones.
    const replaced = !body(doc.blocks[i]).trim() && !hasChildren(depth, i);
    const original = replaced ? before(doc, i) + after(doc, i) : text;
    expect(out.replace(inserted, "").replace(/[\r\n]+$/, "")).toBe(original.replace(/[\r\n]+$/, ""));
    expect(result.doc.blocks.length).toBe(doc.blocks.length + (replaced ? 1 : 2));
  });

  it.each(each)("indenting and outdenting from block %i to the end of its sibling keeps the text", (i) => {
    const open = setAllCollapsed(doc, false);
    const opened = serialize(open);
    const end = subtreeEnd(depth, Math.min(subtreeEnd(depth, i), doc.blocks.length - 1));
    for (const operation of [indentRange, outdentRange]) {
      const next = operation(open, i, end);
      expect(content(serialize(next))).toEqual(content(opened));
      expect(next.blocks.length).toBe(doc.blocks.length);
      expect(before(next, i)).toBe(before(open, i));
      expect(raws(next).slice(end)).toEqual(raws(open).slice(end));
    }
  });

  it.each(each)("saving block %i as shown in the editor changes nothing", (i) => {
    expect(serialize(setDraft(doc, i, shownText(doc.blocks[i])))).toBe(text);
  });

  it.each(each)("editing what is shown of block %i keeps its hidden properties", (i) => {
    const hidden = (raw: string) => raw.split(/\r?\n/).map((line) => line.replace(/^[ \t]*(- )?/, "")).filter((line) => /^(id|collapsed):: /.test(line));
    // Typing above a heading that has no bullet makes a block of its own.
    if (!doc.blocks[i].bullet) return;
    const shown = shownText(doc.blocks[i]);
    for (const draft of [`${shown} changed`, `changed\n${shown}`, `${shown}\nmore`, ""]) {
      const next = setDraft(doc, i, draft);
      replaced(doc, next, i);
      expect(next.blocks.length).toBe(setBody(doc, i, draft).blocks.length);
      expect(hidden(next.blocks[i].raw)).toEqual(hidden(doc.blocks[i].raw));
      // Saving the same text again adds nothing.
      if (next.blocks.length === doc.blocks.length) expect(serialize(setDraft(next, i, draft))).toBe(serialize(next));
    }
  });

  it.each(each)("joining the next block into %i loses nothing and leaves the others alone", (i) => {
    const joined = join(doc, i, i + 1);
    if (!joined) return;
    const next = joined.doc;
    expect(next.blocks.length).toBe(doc.blocks.length - 1);
    expect(next.preamble).toBe(doc.preamble);
    expect(next.blocks.slice(0, i).map((b) => b.raw)).toEqual(doc.blocks.slice(0, i).map((b) => b.raw));
    expect(next.blocks.slice(i + 1).map((b) => b.raw)).toEqual(doc.blocks.slice(i + 2).map((b) => b.raw));
    const letters = (text: string) => text.replace(/collapsed:: *(true|false)/g, "").replace(/[\s-]/g, "").split("").sort().join("");
    expect(letters(next.blocks[i].raw)).toBe(letters(doc.blocks[i].raw + doc.blocks[i + 1].raw));
  });

  it.each(each)("moving block %i keeps every line, and moving it back restores the file", (i) => {
    const open = setAllCollapsed(doc, false);
    const end = subtreeEnd(depth, i);
    // Apart from indentation and which block ends the file without a newline.
    const sorted = (d: Doc) => serialize(d).split(/\r?\n/).map((line) => line.trimStart()).sort();
    for (const by of [-1, 1] as const) {
      const moved = moveRange(open, i, end, by);
      if (!moved) continue;
      expect(sorted(moved.doc).filter(Boolean)).toEqual(sorted(open).filter(Boolean));
      expect(moved.doc.preamble).toBe(open.preamble);
      expect(moved.doc.blocks.length).toBe(open.blocks.length);
      const back = moveRange(moved.doc, moved.from, moved.from + (end - i), by < 0 ? 1 : -1)!;
      expect(back.from).toBe(i);
      expect(content(serialize(back.doc))).toEqual(content(serialize(open)));
    }
  });

  it.each(each)("deleting block %i with its children removes exactly their lines", (i) => {
    const end = subtreeEnd(depth, i);
    expect(serialize(removeRange(doc, i, end))).toBe(before(doc, i) + raws(doc).slice(end).join(""));
    expect(outlineText(doc, i, end)).not.toContain("id:: ");
  });

  it.each(each)("deleting block %i removes exactly its lines", (i) => {
    expect(serialize(remove(doc, i))).toBe(before(doc, i) + after(doc, i));
  });

  it.each(each)("splitting block %i at any position keeps all text", (i) => {
    const draft = body(doc.blocks[i]);
    const visible = (s: string) => s.replace(/\s/g, "").split("").sort().join("");
    for (let cursor = 0; cursor <= draft.length; cursor++) {
      // Splitting inside a surrogate pair is impossible in the editor.
      if (/[\uDC00-\uDFFF]/.test(draft[cursor] ?? "")) continue;
      const result = split(doc, i, draft, cursor);
      // The new block of a collapsed one goes after its children, so more than block `i` is compared.
      const collapsed = isCollapsed(doc.blocks[i]) && hasChildren(depth, i);
      const middle = collapsed ? serialize(result.doc) : replaced(doc, result.doc, i);
      // Apart from whitespace, the only addition is the new bullet.
      expect(visible(middle)).toBe(visible(`${collapsed ? text : doc.blocks[i].raw}-`));
    }
  });

  it.each(each)("Enter at the start of block %i leaves its properties on it", (i) => {
    const draft = body(doc.blocks[i]);
    if (!draft || !doc.blocks[i].bullet) return;
    const result = split(doc, i, draft, 0);
    const texts = result.doc.blocks.map(body);
    expect(texts.slice(i, i + 2)).toEqual(["", draft]);
    expect(result.index).toBe(i + 1);
  });

  it.each(each)("indenting and outdenting block %i only changes leading whitespace", (i) => {
    // Opening a collapsed block is tested on its own.
    const open = setAllCollapsed(doc, false);
    const opened = serialize(open);
    let end = i + 1;
    while (end < depth.length && depth[end] > depth[i]) end++;
    for (const operation of [indent, outdent]) {
      const next = operation(open, i);
      const out = lines(serialize(next));
      const first = lines(before(open, i)).join("").split("\n").length - 1;
      const last = first + lines(raws(open).slice(i, end).join("")).filter(Boolean).length;
      expect(content(serialize(next))).toEqual(content(opened));
      expect(out.slice(0, first)).toEqual(lines(opened).slice(0, first));
      expect(out.slice(last)).toEqual(lines(opened).slice(last));
      expect(next.blocks.length).toBe(open.blocks.length);
    }
  });

  it.each(each)("clicking the task on block %i only adds to it, apart from its marker and dates", (i) => {
    // Without what a click may rewrite: the marker, a repeating date and the end of a clock.
    const kept = (s: string) =>
      s
        .replace(/\b(NOW|LATER|TODO|DOING|DONE|WAITING) ?/, "")
        .replace(/<\d{4}-[^>]*>/g, "<>")
        .replace(/--\[[^\]]*\] => +[\d:]+/g, "");
    for (const change of ["check", "uncheck", "switch"] as const) {
      const next = changeTask(doc, i, change, readConfig(""), new Date(2026, 11, 31, 12));
      if (next === doc) continue;
      const middle = replaced(doc, next, i);
      const added = kept(middle).split(/\r?\n/);
      for (const line of kept(doc.blocks[i].raw).split(/\r?\n/)) {
        expect(added).toContain(line);
        added.splice(added.indexOf(line), 1);
      }
      for (const line of added) expect(line).toMatch(/^\s*(:LOGBOOK:|:END:|CLOCK: .*|\* State .*)?$/);
      if (text.includes("\r\n")) expect(middle).not.toMatch(/[^\r]\n/);
      expect(next.blocks.length).toBe(doc.blocks.length);
      expect(raws(parseDoc(serialize(next)))).toEqual(raws(next));
    }
  });

  it("appending only adds to the end", () => {
    const next = serialize(append(doc, "new"));
    expect(next.startsWith(text)).toBe(true);
    expect(next.slice(text.length).replace(/\r?\n/g, "")).toBe("- new");
  });
});

/** A small seeded generator, so that failures can be reproduced. */
function random(seed: number) {
  return (n: number) => {
    seed = (seed * 48271) % 2147483647;
    return seed % n;
  };
}

describe("random operation sequences", () => {
  const names = Object.keys(fixtures);

  it.each(Array.from({ length: 200 }, (_, n) => n + 1))("seed %i", (seed) => {
    const next = random(seed);
    let doc = parseDoc(fixtures[names[next(names.length)]]);
    const words = (d: Doc) => (serialize(d).match(/w\d+x/g) ?? []).sort();
    let expected: string[] = [];
    for (let step = 0; step < 25; step++) {
      const i = next(doc.blocks.length || 1);
      const block = doc.blocks[i];
      const operation = block ? next(7) : 5;
      const history = `step ${step}, operation ${operation} on block ${i} of ${JSON.stringify(serialize(doc))}`;
      const previous = doc;
      const word = `w${step}x`;
      if (operation === 0) {
        doc = setBody(doc, i, `${body(block)} ${word}`);
        expected.push(word);
        replaced(previous, doc, i);
      } else if (operation === 1) {
        const draft = body(block);
        const collapsed = isCollapsed(block) && hasChildren(depths(doc.blocks), i);
        doc = split(doc, i, draft, next(2) ? draft.length : 0).doc;
        if (!collapsed) replaced(previous, doc, i);
      } else if (operation === 2) {
        expected = expected.filter((w) => !block.raw.includes(w));
        doc = remove(doc, i);
        expect(serialize(doc), history).toBe(before(previous, i) + after(previous, i));
      } else if (operation === 3 || operation === 4) {
        doc = (operation === 3 ? indent : outdent)(doc, i);
        // Apart from the `collapsed::` lines, which opening a block removes.
        const kept = (d: Doc) => content(serialize(d)).filter((line) => !line.startsWith("collapsed::"));
        expect(kept(doc), history).toEqual(kept(previous));
      } else if (operation === 6) {
        const change = (["check", "uncheck", "switch"] as const)[next(3)];
        doc = changeTask(doc, i, change, readConfig(""), new Date(2026, 11, 31, 12, 0, step));
        replaced(previous, doc, i);
      } else {
        doc = append(doc, word);
        expected.push(word);
        expect(serialize(doc).startsWith(serialize(previous)), history).toBe(true);
      }
      expect(words(doc), history).toEqual([...expected].sort());
      // What is saved must be read back the same way.
      expect(raws(parseDoc(serialize(doc))), history).toEqual(raws(doc));
    }
  });
});

describe("saving a graph", () => {
  const files: Record<string, string> = {
    "logseq/config.edn": "{:file/name-format :triple-lowbar}\n",
    "pages/foo.md": "title:: Bar\n\n- belongs to Bar\n",
    "pages/baz.md": "- title:: Qux\n- belongs to Qux\n",
    "pages/links.md": "- see [[foo]] and [[new/page]]\n",
    "journals/2026_12_29.md": "- yesterday\n",
    ...Object.fromEntries(Object.entries(fixtures).map(([name, text]) => [`pages/${name}.md`, text])),
  };

  async function open() {
    const storage = new MemoryStorage(files);
    const graph = new Graph(storage);
    await graph.refresh();
    const changed = async () => {
      const result: string[] = [];
      for (const { path } of await storage.list()) if ((await storage.read(path)) !== files[path]) result.push(path);
      return result;
    };
    return { storage, graph, changed };
  }

  const operations: [string, (d: Doc) => Doc][] = [
    ["edit", (d) => setBody(d, 0, "changed")],
    ["split", (d) => split(d, 0, body(d.blocks[0]), 1).doc],
    ["delete", (d) => remove(d, 0)],
    ["outdent", (d) => outdent(d, 1)],
    ["indent", (d) => indent(d, 3)],
    ["append", (d) => append(d, "new")],
  ];

  it.each(operations)("%s writes only the page's own file", async (_, operation) => {
    const { graph, changed } = await open();
    await graph.update("nested", operation);
    expect(await changed()).toEqual(["pages/nested.md"]);
  });

  it.each([
    ["new/page", "pages/new___page.md"],
    ["Dec 30th, 2026", "journals/2026_12_30.md"],
  ])("creating %s adds one file", async (title, path) => {
    const { graph, changed } = await open();
    await graph.update(title, (d) => append(d, "x"));
    expect(await changed()).toEqual([path]);
  });

  it("never writes into the file of another page", async () => {
    const { graph, changed } = await open();
    await expect(graph.update("foo", (d) => append(d, "meant for foo"))).rejects.toThrow("Bar");
    await expect(graph.update("baz", (d) => append(d, "meant for baz"))).rejects.toThrow("Qux");
    expect(await changed()).toEqual([]);
  });

  it("writes nothing when nothing changed", async () => {
    const { graph, storage } = await open();
    const list = await storage.list();
    for (const name of Object.keys(fixtures)) {
      const title = name === "preamble" ? "Page" : name;
      await graph.update(title, (d) => setBody(d, 0, body(d.blocks[0])));
    }
    expect(await storage.list()).toEqual(list);
  });

  it("applies concurrent edits one after another", async () => {
    const { graph, storage } = await open();
    await Promise.all(["x", "y", "z"].map((word) => graph.update("plain", (d) => append(d, word))));
    expect(await storage.read("pages/plain.md")).toBe(`${fixtures.plain}- x\n- y\n- z\n`);
  });

  it("does not recreate or overwrite a file that appeared or vanished elsewhere", async () => {
    const { graph, storage } = await open();
    storage.put("pages/fresh.md", "- from sync\n");
    await expect(graph.update("fresh", (d) => append(d, "mine"))).rejects.toThrow("changed on disk");
    expect(await storage.read("pages/fresh.md")).toBe("- from sync\n");
  });
});

describe("collapsed blocks", () => {
  const closed = "- a\n  collapsed:: true\n\t- b\n- c\n";

  it("get a new sibling after their children on Enter", () => {
    const { doc, index } = split(parseDoc(closed), 0, "a\ncollapsed:: true", 1);
    expect(index).toBe(2);
    expect(serialize(doc)).toBe("- a\n  collapsed:: true\n\t- b\n-\n- c\n");
  });

  it("are opened when a block is indented into them", () => {
    expect(serialize(indent(parseDoc(closed), 2))).toBe("- a\n\t- b\n\t- c\n");
  });

  it("are opened when outdenting gives them more children", () => {
    const doc = parseDoc("- a\n\t- b\n\t  collapsed:: true\n\t\t- c\n\t- d\n");
    expect(serialize(outdent(doc, 1))).toBe("- a\n- b\n\t- c\n\t- d\n");
  });

  it("keep the property below the dates, and above a code block", () => {
    expect(serialize(setCollapsed(parseDoc("- TODO a\n  SCHEDULED: <2026-12-30 Wed>\n"), 0, true))).toBe(
      "- TODO a\n  SCHEDULED: <2026-12-30 Wed>\n  collapsed:: true\n",
    );
    expect(serialize(setCollapsed(parseDoc("- ```js\n  x\n  ```\n"), 0, true))).toBe("- collapsed:: true\n  ```js\n  x\n  ```\n");
  });
});

describe("pasting blocks", () => {
  it("reads an outline or paragraphs, and leaves anything else alone", () => {
    expect(pastedBlocks("  - a\r\n    - b\r\n  - c\r\n")).toEqual([
      { text: "a", depth: 0 },
      { text: "b", depth: 1 },
      { text: "c", depth: 0 },
    ]);
    expect(pastedBlocks("one\nstill one\n\n\ntwo\n")?.map((b) => b.text)).toEqual(["one\nstill one", "two"]);
    for (const text of ["a", "a\nb", "- a", "```\n- a\n\n- b\n```"]) expect(pastedBlocks(text)).toBeNull();
  });

  it("keeps headings, tables, quotes and code from a web page as one block each", () => {
    const texts = ["## Heading", "| a | b |\n|---|---|\n| 1 | 2 |", "> quoted\n> twice", "```js\n- b\n\n# c\n```", "![a](https://example.com/a.png)"];
    const result = paste(parseDoc("- x\n- y\n"), 0, "x", texts.map((text) => ({ text, depth: 0 })))!;
    expect(result.doc.blocks.map(body)).toEqual(["x", ...texts, "y"]);
    expect(serialize(result.doc).startsWith("- x\n- ## Heading\n")).toBe(true);
    expect(serialize(result.doc).endsWith("- y\n")).toBe(true);
  });

  const blocks = pastedBlocks("- x\n\t- y")!;
  const pasted = (text: string, i: number, draft: string) => {
    const result = paste(parseDoc(text), i, draft, blocks);
    return result && serialize(result.doc);
  };

  it("replaces an empty block, and otherwise follows it in the file's indentation", () => {
    expect(pasted("- a\n-\n- c\n", 1, "")).toBe("- a\n- x\n\t- y\n- c\n");
    expect(pasted("- a\n  - b\n- c\n", 1, "b!")).toBe("- a\n  - b!\n  - x\n    - y\n- c\n");
    expect(pasted("- a\n\t- b\n", 0, "a")).toBe("- a\n\t- x\n\t\t- y\n\t- b\n");
    expect(pasted("- a\n  collapsed:: true\n\t- b\n", 0, "a\ncollapsed:: true")).toBe("- a\n  collapsed:: true\n\t- b\n- x\n\t- y\n");
  });
});

describe("removing an image", () => {
  const link = "![a](../assets/a.png){:width 9}";
  const removed = (text: string, i = 0, nth = 0) => {
    const next = removeLink(parseDoc(text), i, link, nth);
    return next && serialize(next);
  };

  it("removes only the link, and the line it had to itself", () => {
    expect(removed(`- é ${link} b\n- c ${link}\n`)).toBe(`- é  b\n- c ${link}\n`);
    expect(removed(`- a\n\t- b\n\t  ${link}\n\t  id:: 1\n- c\n`, 1)).toBe("- a\n\t- b\n\t  id:: 1\n- c\n");
    expect(removed(`- a\r\n  ${link}\r\n- c\r\n`)).toBe("- a\r\n- c\r\n");
    expect(removed(`- a\r\n  ${link}`)).toBe("- a");
    expect(removed(`- ${link}\n- c\n`)).toBe("- \n- c\n");
    expect(removed(`- TODO ${link}\n`)).toBe("- TODO \n");
  });

  it("removes the one asked for, not the same text in code", () => {
    expect(removed(`- ${link} x ${link}\n`, 0, 1)).toBe(`- ${link} x \n`);
    expect(removed(`- \`${link}\` ${link}\n`)).toBe(`- \`${link}\` \n`);
    expect(removed(`- \`\`\`\n  ${link}\n  \`\`\`\n`)).toBeNull();
    expect(removed(`- ${link}\n`, 0, 1)).toBeNull();
  });
});

describe("recycling an attachment", () => {
  const open = async (files: Record<string, string>) => {
    const storage = new MemoryStorage({ "assets/a b.png": "image", ...files });
    const graph = new Graph(storage);
    await graph.refresh();
    return { storage, graph };
  };

  it.each(["../assets/a%20b.png", "../assets/a b.png", "[[a b.png]]"])("keeps a file still named as %s", async (name) => {
    const { storage, graph } = await open({ "pages/x.md": `- ${name}\n` });
    expect(await graph.recycleAsset("assets/a b.png")).toBe("pages/x.md");
    expect(storage.recycled.size).toBe(0);
  });

  it("sees a use added on disk since the last read", async () => {
    const { storage, graph } = await open({ "pages/x.md": "- a\n" });
    storage.put("journals/2026_01_01.md", "- ![](../assets/a%20b.png)\n");
    expect(await graph.recycleAsset("assets/a b.png")).toBe("journals/2026_01_01.md");
  });

  it("moves a PDF's highlights along with it, and nothing else", async () => {
    const files = { "assets/b.pdf": "pdf", "assets/b.edn": "{}", "assets/b/1_x.png": "area", "assets/b/used.png": "area", "assets/c.edn": "{}" };
    const { storage, graph } = await open({ ...files, "pages/x.md": "- ![](../assets/b/used.png)\n" });
    expect(await graph.recycleAsset("assets/b.pdf")).toBeNull();
    expect([...storage.recycled.keys()].sort()).toEqual(["assets_b.edn", "assets_b.pdf", "assets_b_1_x.png"]);
  });

  it("keeps the highlights of a PDF that is in use", async () => {
    const { storage, graph } = await open({ "assets/b.pdf": "pdf", "assets/b.edn": "{}", "pages/hls__b.md": "file-path:: ../assets/b.pdf\n" });
    expect(await graph.recycleAsset("assets/b.pdf")).toBe("pages/hls__b.md");
    expect(storage.recycled.size).toBe(0);
  });

  it("moves an unused one aside", async () => {
    const { storage, graph } = await open({ "pages/x.md": "- a\n" });
    expect(await graph.recycleAsset("assets/a b.png")).toBeNull();
    expect([...storage.recycled.keys()]).toEqual(["assets_a b.png"]);
    await expect(storage.readAsset("assets/a b.png")).rejects.toThrow();
  });
});

describe("changing a setting", () => {
  const key = ":feature/enable-journals?";

  it.each([
    ["", "{:feature/enable-journals? false}\n"],
    ["{}\n", "{:feature/enable-journals? false}\n"],
    [";; only a comment", ";; only a comment\n{:feature/enable-journals? false}\n"],
    ["{:a 1}\n", "{:a 1\n :feature/enable-journals? false}\n"],
    ["{:a 1 ; last\r\n}\r\n", "{:a 1 ; last\r\n\r\n :feature/enable-journals? false}\r\n"],
    ['{;; :feature/enable-journals? true\n :a "}" :feature/enable-journals?  true ;x\n :b #{\\} 2}}', '{;; :feature/enable-journals? true\n :a "}" :feature/enable-journals?  false ;x\n :b #{\\} 2}}'],
    ["{:q {:feature/enable-journals? true} #_ :x #_1}", "{:q {:feature/enable-journals? true} #_ :x #_1\n :feature/enable-journals? false}"],
  ])("changes only the entry in %j", (before, after) => {
    expect(ednSet(before, key, "false")).toBe(after);
    expect(ednGet(after, key)).toBe("false");
  });

  it("refuses a file it cannot read", () => {
    for (const edn of ["{:a", '{:a "', "[1]"]) expect(() => ednSet(edn, key, "false")).toThrow();
  });

  it("does not write over a change made elsewhere", async () => {
    const storage = new MemoryStorage({ "logseq/config.edn": "{:a 1}\n" });
    const graph = new Graph(storage);
    await graph.refresh();
    storage.put("logseq/config.edn", "{:a 2}\n");
    await expect(graph.setJournals(false)).rejects.toThrow();
    expect(await storage.read("logseq/config.edn")).toBe("{:a 2}\n");
    await graph.setJournals(false);
    expect(await storage.read("logseq/config.edn")).toBe("{:a 2\n :feature/enable-journals? false}\n");
    expect(graph.config.journals).toBe(false);
    await graph.setHomePage('A "b"');
    expect(graph.config.homePage).toBe('A "b"');
  });
});

describe("favorites", () => {
  const open = async (config?: string) => {
    const storage = new MemoryStorage(config === undefined ? {} : { "logseq/config.edn": config });
    const graph = new Graph(storage);
    await graph.refresh();
    return { storage, graph, read: () => storage.read("logseq/config.edn") };
  };

  it("adds a page first and takes it out again, leaving the rest of the file alone", async () => {
    const config = ';; mine\r\n{:favorites ["Old"] ; keep\r\n :x 1}\r\n';
    const { graph, read } = await open(config);
    await graph.setFavorite('Say "hi"', true);
    expect(await read()).toBe(config.replace('["Old"]', '["Say \\"hi\\"" "Old"]'));
    expect(graph.isFavorite('say "HI"')).toBe(true);
    await graph.setFavorite('Say "hi"', false);
    expect(await read()).toBe(config);
  });

  it.each([undefined, "{}\n", "{:favorites []}\n", '{:favorites\n [\n  "a"]}\n'])("adds to %j", async (config) => {
    const { graph } = await open(config);
    await graph.setFavorite("Page", true);
    expect(graph.config.favorites[0]).toBe("Page");
  });

  it("does not overwrite a config changed elsewhere", async () => {
    const { storage, graph, read } = await open("{}\n");
    await storage.write("logseq/config.edn", "{}\n", "{:x 1}\n");
    await expect(graph.setFavorite("Page", true)).rejects.toThrow();
    expect(await read()).toBe("{:x 1}\n");
  });

  it("writes nothing when the list cannot be read back", async () => {
    const config = '{:favorites ["a" ; one\n "b"]}\n';
    const { graph, read } = await open(config);
    await expect(graph.setFavorite("Page", true)).rejects.toThrow(/favorites/);
    expect(await read()).toBe(config);
  });
});

describe("renaming and deleting pages", () => {
  const files = {
    "pages/Old.md": "- about [[Old]]\n",
    "pages/Old___sub.md": "- child\n",
    "pages/Taken.md": "- taken\n",
    "journals/2026_01_01.md":
      "- [[old]] #Old, [[Old/sub]] [x]([[Old]]) #[[Old]] {{embed [[Old]]}}\r\n  tags:: a, Old\r\n- `[[Old]]` and #Older\r\n- ```\r\n  [[Old]]\r\n  ```\r\n\t- end [[Old]]",
    "logseq/config.edn": '{:file/name-format :triple-lowbar\n :favorites ["Old" "Taken"]}\n',
  };
  const setup = async () => {
    const storage = new MemoryStorage(files);
    const graph = new Graph(storage);
    await graph.refresh();
    return { storage, graph };
  };

  it("changes only the links, tags and favorites that point to the page", async () => {
    const { storage, graph } = await setup();
    expect(await graph.rename("Old", "New name")).toEqual({ title: "New name", stale: [] });
    expect(await storage.read("pages/New name.md")).toBe("- about [[New name]]\n");
    expect(await storage.read("pages/New name___sub.md")).toBe("- child\n");
    expect(await storage.read("journals/2026_01_01.md")).toBe(
      "- [[New name]] #[[New name]], [[New name/sub]] [x]([[New name]]) #[[New name]] {{embed [[New name]]}}\r\n  tags:: a, New name\r\n- `[[Old]]` and #Older\r\n- ```\r\n  [[Old]]\r\n  ```\r\n\t- end [[New name]]",
    );
    expect(await storage.read("logseq/config.edn")).toContain(':favorites ["New name" "Taken"]');
    await expect(storage.read("pages/Old.md")).rejects.toThrow();
  });

  it("keeps the home page pointing at a renamed page", async () => {
    const storage = new MemoryStorage({ "pages/Old.md": "- a\n", "logseq/config.edn": '{:default-home {:page "old"} :x 1}\n' });
    const graph = new Graph(storage);
    await graph.refresh();
    await graph.rename("Old", "New");
    expect(await storage.read("logseq/config.edn")).toBe('{:default-home {:page "New"} :x 1}\n');
  });

  it("writes nothing over another page", async () => {
    for (const name of ["Taken", "taken", "", "a]]b", "Jan 1st, 2027"]) {
      const { storage, graph } = await setup();
      await expect(graph.rename("Old", name)).rejects.toThrow();
      for (const [path, text] of Object.entries(files)) expect(await storage.read(path)).toBe(text);
    }
  });

  it("renames by case only", async () => {
    const { storage, graph } = await setup();
    await graph.rename("Taken", "TAKEN");
    expect(await storage.read("pages/TAKEN.md")).toBe("- taken\n");
  });

  it("keeps a name that a file name cannot hold in `title::`", async () => {
    // Under the legacy format a dot in a file name stands for a slash.
    const storage = new MemoryStorage({ "pages/Taken.md": "- taken\n" });
    const graph = new Graph(storage);
    await graph.refresh();
    await graph.rename("Taken", "v1.2");
    expect(graph.page("v1.2").path).toBeTruthy();
    expect(await storage.read(graph.page("v1.2").path!)).toBe("title:: v1.2\n- taken\n");
  });

  it("recycles a deleted page and leaves the links", async () => {
    const { storage, graph } = await setup();
    await graph.delete("Old");
    expect(storage.recycled.has("pages_Old.md")).toBe(true);
    expect(await storage.read("journals/2026_01_01.md")).toBe(files["journals/2026_01_01.md"]);
    expect(await storage.read("logseq/config.edn")).toContain(':favorites ["Taken"]');
    expect(graph.page("Old").path).toBeNull();
  });
});

describe("rewriting links", () => {
  const renames = new Map([["old", "New name"]]);

  /** Text that mentions the page without linking to it, or only looks as if it did. */
  const untouched = [
    "Old, old and Older",
    "[[Older]] [[Bold]] [[ Old ]] [Old] [[Old",
    "#Older #Bold a#Old #Old! (#Old) #Old:x #Old,x \\#Old",
    "https://example.com/#Old http://example.com/Old",
    "[Old](Old) ![Old](../assets/Old.png) [x](#Old)",
    "`[[Old]]` and `#Old` and ``a ` [[Old]]``",
    "Old:: value",
    "related:: Old",
    "```\n[[Old]] #Old\ntags:: Old\n```",
    "~~~js\n[[Old]]\n~~~",
    "``` clojure\n;; [[Old]]\n```",
    "TODO ```\n[[Old]]\n```",
    "> ```\n> [[Old]]\n> ```",
    "#+BEGIN_SRC clojure\n[[Old]]\n#+END_SRC",
    "#+BEGIN_EXAMPLE\n#Old\n#+END_EXAMPLE",
  ];

  /** Text with links, and what it should become. */
  const changed: [string, string][] = [
    ["[[Old]][[old]] [[OLD]]", "[[New name]][[New name]] [[New name]]"],
    ["#Old, #old. #OLD", "#[[New name]], #[[New name]]. #[[New name]]"],
    ["#[[Old]] [label]([[Old]])", "#[[New name]] [label]([[New name]])"],
    ["**[[Old]]** ~~[[Old]]~~ ==#Old ==", "**[[New name]]** ~~[[New name]]~~ ==#Old =="],
    ["tags:: Old, Older, [[Old]]", "tags:: New name, Older, [[New name]]"],
    ["related:: [[Old]], #Old", "related:: [[New name]], #[[New name]]"],
    ["{{embed [[Old]]}} {{query (and [[Old]] #Old )}}", "{{embed [[New name]]}} {{query (and [[New name]] #[[New name]] )}}"],
    ["#+BEGIN_QUERY\n{:inputs [\"old\"] :query [[Old]]}\n#+END_QUERY", "#+BEGIN_QUERY\n{:inputs [\"old\"] :query [[New name]]}\n#+END_QUERY"],
    ["`code` [[Old]] `more`", "`code` [[New name]] `more`"],
    ["[[plans for [[Old]]]]", "[[plans for [[New name]]]]"],
    ["```\ncode\n```\n[[Old]]", "```\ncode\n```\n[[New name]]"],
    ["| [[Old]] | b |", "| [[New name]] | b |"],
    ["SCHEDULED: <2027-01-01 Fri>\n:LOGBOOK:\n[[Old]]\n:END:", "SCHEDULED: <2027-01-01 Fri>\n:LOGBOOK:\n[[New name]]\n:END:"],
  ];

  const cases: [string, string][] = [...untouched.map((t): [string, string] => [t, t]), ...changed];

  /** The cases as one file of nested blocks. */
  const page = (side: 0 | 1, eol: string, ended: boolean, start: number) =>
    cases
      .map((_, n) => cases[(n + start) % cases.length][side])
      .map((text, n) => {
        const indent = "\t".repeat(n % 3);
        return `${indent}- ${text.split("\n").join(`${eol}${indent}  `)}`;
      })
      .join(eol) + (ended ? eol : "");

  it.each(cases)("%j", (from, to) => {
    expect(renameRefs(`- ${from.replace(/\n/g, "\n  ")}\n`, renames)).toBe(`- ${to.replace(/\n/g, "\n  ")}\n`);
  });

  it.each(cases.map((_, n) => n))("keeps every other byte, with the cases starting at %i", (start) => {
    for (const eol of ["\n", "\r\n"]) {
      for (const ended of [true, false]) {
        expect(renameRefs(page(0, eol, ended, start), renames)).toBe(page(1, eol, ended, start));
      }
    }
  });

  const samples = import.meta.glob("../sample-graphs/features/**/*.{md,edn}", { query: "?raw", import: "default", eager: true });
  const corpus = [...Object.entries(fixtures), ...Object.entries(samples)] as [string, string][];
  const shape = (text: string) => parseDoc(text).blocks.map((b) => [b.indent, b.bullet]);

  it.each(corpus)("%s: a rename of some other page changes nothing", (_, text) => {
    expect(renameRefs(text, new Map([["no such page", "x"]]))).toBe(text);
    expect(renameRefs(text, new Map())).toBe(text);
  });

  it.each(corpus)("%s: renaming every page it links to changes only those links", (_, text) => {
    const names = [...new Set(parseDoc(text).refs.map(key))].filter((n) => !/[[\]]/.test(n));
    const all = new Map(names.map((name, i) => [name, `zz${i}zz`]));
    const next = renameRefs(text, all);
    expect(shape(next)).toEqual(shape(text));
    // No link is left pointing at an old name.
    expect(parseDoc(next).refs.map(key).filter((ref) => all.has(ref))).toEqual([]);
    // With the names put back, the text is what it was, apart from their case.
    const restored = next.replace(/zz(\d+)zz/g, (_, i) => names[Number(i)]);
    expect(restored.toLowerCase()).toBe(text.toLowerCase());
  });

  /** What `mldoc` reads as code. */
  const code = (node: unknown, out: string[] = []): string[] => {
    if (Array.isArray(node) && (node[0] === "Src" || node[0] === "Code" || node[0] === "Example")) out.push(JSON.stringify(node));
    else if (node && typeof node === "object") Object.values(node).forEach((child) => code(child, out));
    return out;
  };

  /** The same numbers every run. */
  const numbers = () => {
    let seed = 1;
    return (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  };
  const back = (text: string) => text.replace(/Zzz/g, "Old");

  /** What must hold for any input. Returns what went wrong. */
  const damage = (page: string) => {
    const next = renameRefs(page, new Map([["old", "Zzz"]]));
    if (back(next) !== page) return "other bytes changed";
    const read = () => JSON.stringify(code(parse(page)));
    const before = read();
    // `mldoc` reads some runs of backticks differently from one call to the next. There is no code to
    // compare with then.
    if (read() !== before) return null;
    const now = code(parse(next));
    if (back(JSON.stringify(now)) !== before) return "code changed";
    return now.some((c) => c.includes("Zzz")) ? "renamed in code" : null;
  };

  it("changes nothing but links, and no code, in thousands of broken pages", () => {
    const pieces = [
      "[[Old]]", "#Old", "text", " ", " ", "\n", "\n", "`", "``", "```", "~~~", "> ", "- ", "  ", "\t", "TODO ", "## ",
      "#+BEGIN_SRC\n", "#+END_SRC\n", "#+BEGIN_QUERY\n", "#+END_QUERY\n", "tags:: ", "| ", "**", "(", "]]", "[[", "é ",
    ];
    const random = numbers();
    const failures: string[] = [];
    for (let run = 0; run < 20000 && failures.length < 5; run++) {
      const text = Array.from({ length: 1 + random(24) }, () => pieces[random(pieces.length)]).join("");
      const page = `- ${text}\n- [[Old]]\n`;
      const wrong = damage(page);
      if (wrong) failures.push(`${wrong}: ${JSON.stringify(page)}`);
    }
    expect(failures).toEqual([]);
  }, 60_000);

  it("leaves no link behind in thousands of well-formed pages", () => {
    const blocks = [
      "[[Old]]", "a #Old b", "TODO [#A] [[Old]]", "## [[Old]]", "> [[Old]] quoted", "`[[Old]]` then [[Old]]",
      "```\n[[Old]]\n```", "```js\n#Old\n```\nafter [[Old]]", "> ```\n> [[Old]]\n> ```", "| [[Old]] |\n|---|",
      "#+BEGIN_QUERY\n{:query [[Old]]}\n#+END_QUERY", "#+BEGIN_SRC\n[[Old]]\n#+END_SRC", "tags:: Old, x", "plain",
      "[x]([[Old]]) **#Old** {{embed [[Old]]}}", "SCHEDULED: <2027-01-01 Fri>\n[[Old]]",
    ];
    const random = numbers();
    const failures: string[] = [];
    for (let run = 0; run < 3000 && failures.length < 5; run++) {
      const page = Array.from({ length: 1 + random(6) }, () => {
        const indent = "\t".repeat(random(3));
        return `${indent}- ${blocks[random(blocks.length)].replace(/\n/g, `\n${indent}  `)}\n`;
      }).join("");
      const left = parse(renameRefs(page, new Map([["old", "Zzz"]]))).flatMap(([node]) => refs(node));
      const wrong = damage(page) ?? (left.includes("Old") ? "link left" : null);
      if (wrong) failures.push(`${wrong}: ${JSON.stringify(page)}`);
    }
    expect(failures).toEqual([]);
  }, 60_000);

  it("adds `title::` without disturbing what the file starts with", () => {
    expect(setTitle("- a\n", "T $1")).toBe("title:: T $1\n- a\n");
    expect(setTitle("\ufeff- a\n", "T")).toBe("\ufefftitle:: T\n- a\n");
    expect(setTitle("---\nk: v\n---\n- a\n", "T")).toBe("---\nk: v\n---\ntitle:: T\n- a\n");
    expect(setTitle("title:: Was\r\nicon:: x\r\n- title:: not this\r\n", "T")).toBe("title:: T\r\nicon:: x\r\n- title:: not this\r\n");
    expect(setTitle("- icon:: x\n- a\n", "T")).toBe("- title:: T\n  icon:: x\n- a\n");
    expect(setTitle("- title:: Was\n- a\n", "T")).toBe("- title:: T\n- a\n");
    expect(setTitle("- a\n  title:: of a book\n", "T")).toBe("title:: T\n- a\n  title:: of a book\n");
    expect(setTitle("", "T")).toBe("title:: T\n");
  });
});

describe("renaming when files get in the way", () => {
  const files = { "pages/Old.md": "- a\n", "pages/Old%2Fsub.md": "- b\n", "pages/x.md": "- [[Old]]\n", "pages/y.md": "- [[Old]]\n" };

  const setup = async (storage = new MemoryStorage(files)) => {
    const graph = new Graph(storage);
    await graph.refresh();
    return { storage, graph };
  };
  const all = async (storage: MemoryStorage) =>
    Object.fromEntries(await Promise.all((await storage.list()).map(async ({ path }) => [path, await storage.read(path)])));

  it("leaves a file that changed meanwhile as it is, and says so", async () => {
    class Racing extends MemoryStorage {
      async write(path: string, expected: string | null, content: string) {
        // Syncthing brings in a change just before the write.
        if (path === "pages/x.md") this.put(path, "- [[Old]] from elsewhere\n");
        return super.write(path, expected, content);
      }
    }
    const { storage, graph } = await setup(new Racing(files));
    expect((await graph.rename("Old", "New")).stale).toEqual(["pages/x.md"]);
    expect(await all(storage)).toEqual({
      "pages/New.md": "- a\n",
      "pages/New%2Fsub.md": "- b\n",
      "pages/x.md": "- [[Old]] from elsewhere\n",
      "pages/y.md": "- [[New]]\n",
    });
    expect(graph.doc(graph.page("x")).blocks[0].raw).toBe("- [[Old]] from elsewhere\n");
  });

  it("moves back what it has moved if a later file cannot be", async () => {
    class Failing extends MemoryStorage {
      async rename(from: string, to: string, expected: string) {
        if (from === "pages/Old%2Fsub.md") throw new ConflictError();
        return super.rename(from, to, expected);
      }
    }
    const { storage, graph } = await setup(new Failing(files));
    await expect(graph.rename("Old", "New")).rejects.toThrow(ConflictError);
    expect(await all(storage)).toEqual(files);
    expect(graph.page("Old").path).toBe("pages/Old.md");
  });

  it("refuses to move a page onto a file that another page claims", async () => {
    const taken = { ...files, "pages/New.md": "title:: Something else\n" };
    const { storage, graph } = await setup(new MemoryStorage(taken));
    await expect(graph.rename("Old", "New")).rejects.toThrow("pages/New.md");
    expect(await all(storage)).toEqual(taken);
  });

  it("reads what changed on disk before rewriting", async () => {
    const { storage, graph } = await setup();
    storage.put("pages/x.md", "- [[Old]] edited elsewhere\n");
    storage.put("pages/z.md", "- new [[Old]]\n");
    await graph.rename("Old", "New");
    expect(await storage.read("pages/x.md")).toBe("- [[New]] edited elsewhere\n");
    expect(await storage.read("pages/z.md")).toBe("- new [[New]]\n");
  });

  it("writes only the files that mention the page", async () => {
    const written: string[] = [];
    class Watching extends MemoryStorage {
      async write(path: string, expected: string | null, content: string) {
        written.push(path);
        return super.write(path, expected, content);
      }
    }
    const { graph } = await setup(new Watching({ ...files, "pages/other.md": "- [[Older]] `[[Old]]`\n" }));
    await graph.rename("Old", "New");
    expect(written.sort()).toEqual(["pages/x.md", "pages/y.md"]);
  });

  it("can be undone by renaming back", async () => {
    const { storage, graph } = await setup();
    await graph.rename("Old", "New");
    await graph.rename("New", "Old");
    expect(await all(storage)).toEqual(files);
  });
});

describe("failing halfway through several files", () => {
  const files = {
    "pages/Old.md": "- a [[Old]]\n",
    "pages/Old%2Fsub.md": "- b\n",
    "pages/named.md": "title:: Old/other\n- c\n",
    "pages/x.md": "- [[Old]] and [[Old/sub]]\n",
    "journals/2026_01_01.md": "- #Old\n",
    "logseq/config.edn": '{:favorites ["Old"] :default-home {:page "Old"}}\n',
  };

  /** Fails its `at`th change, and with `dies` every one after it, as when the app is closed. */
  class Failing extends MemoryStorage {
    count = 0;
    constructor(private at: number, private dies: boolean) {
      super(files);
    }
    private step() {
      this.count++;
      if (this.count === this.at || (this.dies && this.count > this.at)) throw new Error("failed");
    }
    async rename(from: string, to: string, expected: string) {
      this.step();
      return super.rename(from, to, expected);
    }
    async write(path: string, expected: string | null, content: string) {
      this.step();
      return super.write(path, expected, content);
    }
    heal() {
      this.at = 0;
      this.dies = false;
    }
  }

  const all = async (storage: MemoryStorage) =>
    Object.fromEntries(await Promise.all((await storage.list()).map(async ({ path }) => [path, await storage.read(path)])));
  const open = async (storage: MemoryStorage) => {
    const graph = new Graph(storage);
    await graph.refresh();
    return graph;
  };
  const renamed = async () => {
    const storage = new MemoryStorage(files);
    await (await open(storage)).rename("Old", "New");
    return all(storage);
  };

  // Three moves and six writes.
  const steps = Array.from({ length: 9 }, (_, i) => i + 1);

  it.each(steps.flatMap((at) => [[at, false], [at, true]] as const))("at change %i (app closed: %s), loses no text and can be finished", async (at, dies) => {
    const done = await renamed();
    const storage = new Failing(at, dies);
    const graph = await open(storage);
    const outcome = await graph.rename("Old", "New").then(
      ({ stale }) => ({ stale, error: "" }),
      (error: Error) => ({ stale: [] as string[], error: error.message }),
    );
    const between = await all(storage);

    // Every file is still there, as it was or as it is meant to be.
    expect(Object.keys(between)).toHaveLength(Object.keys(files).length);
    for (const text of Object.values(between)) expect([...Object.values(files), ...Object.values(done)]).toContain(text);
    // What is not as meant is either untouched as a whole, or said so.
    const unchanged = Object.entries(files).every(([path, text]) => between[path] === text);
    if (!unchanged) {
      for (const [path, text] of Object.entries(between)) {
        if (done[path] !== text) expect(outcome.stale.includes(path) || /partly renamed/i.test(outcome.error)).toBe(true);
      }
    }

    storage.heal();
    await (await open(storage)).rename("Old", "New");
    expect(await all(storage)).toEqual(done);
  });

  it("changes nothing if a file cannot be read", async () => {
    class Unreadable extends MemoryStorage {
      async read(path: string) {
        if (path === "pages/x.md") throw new Error("unreadable");
        return super.read(path);
      }
    }
    const storage = new Unreadable(files);
    const graph = await open(storage);
    await expect(graph.rename("Old", "New")).rejects.toThrow("pages/x.md");
    for (const [path, text] of Object.entries(files)) if (path !== "pages/x.md") expect(await storage.read(path)).toBe(text);
  });

  it("points the links at an existing page if the old one has no file, but merges no files", async () => {
    const storage = new MemoryStorage({ "pages/New.md": "- n\n", "pages/x.md": "- [[Old]]\n" });
    await (await open(storage)).rename("Old", "New");
    expect(await all(storage)).toEqual({ "pages/New.md": "- n\n", "pages/x.md": "- [[New]]\n" });
  });

  it("says that a page was deleted when only the favorites could not be updated", async () => {
    const storage = new Failing(1, false);
    const graph = await open(storage);
    expect(await graph.delete("Old")).toMatch(/favorites/);
    expect(storage.recycled.has("pages_Old.md")).toBe(true);
    expect(await storage.read("logseq/config.edn")).toBe(files["logseq/config.edn"]);
  });
});

describe("renaming a property with its page", () => {
  const rename = (text: string) => renameProperty(text, "author", "writer");

  it.each([
    ["- author:: Anna\n", "- writer:: Anna\n"],
    ["- a\n  Author:: x\n\t- author:: y", "- a\n  writer:: x\n\t- writer:: y"],
    ["author:: Page\r\ntags:: author\r\n\r\n- b\r\n  author::\r\n", "writer:: Page\r\ntags:: author\r\n\r\n- b\r\n  writer::\r\n"],
    ["- TODO a\n  SCHEDULED: <2027-01-01 Fri>\n  author:: x\n  id:: 1\n", "- TODO a\n  SCHEDULED: <2027-01-01 Fri>\n  writer:: x\n  id:: 1\n"],
  ])("renames the key in %j", (before, after) => {
    expect(rename(before)).toEqual({ text: after, clash: false });
  });

  it.each([
    "- author\n- the author:: of it\n- co-author:: x\n- authors:: x\n- key:: author\n",
    "- ```\n  author:: x\n  ```\n",
    "- `author:: x`\n",
    "- #+BEGIN_SRC\n  author:: x\n  #+END_SRC\n",
  ])("leaves %j alone", (text) => {
    expect(rename(text)).toEqual({ text, clash: false });
  });

  it("overwrites no property, and says where it could not rename", () => {
    const text = "- author:: a\n  writer:: b\n- author:: c\n";
    expect(rename(text)).toEqual({ text: "- author:: a\n  writer:: b\n- writer:: c\n", clash: true });
    expect(renameProperty(text, "author", null)).toEqual({ text, clash: true });
  });

  it("follows what Logseq counts as a link", () => {
    expect(propertyRename("Author", "Main Writer", "")).toEqual({ from: "author", to: "main-writer" });
    expect(propertyRename("author", "a/b", "")).toEqual({ from: "author", to: null });
    expect(propertyRename("author", "Title", "")).toEqual({ from: "author", to: null });
    for (const builtIn of ["title", "id", "tags", "alias", "collapsed", "icon"]) expect(propertyRename(builtIn, "x", "")).toBeNull();
    expect(propertyRename("two words", "x", "")).toBeNull();
    expect(propertyRename("Author", "author", "")).toBeNull();
    expect(propertyRename("author", "x", "{:property-pages/enabled? false}")).toBeNull();
    expect(propertyRename("author", "x", "{:property-pages/excludelist #{:duration :author}}")).toBeNull();
    expect(propertyRename("author", "x", ";; {:property-pages/enabled? false}\n{}")).not.toBeNull();
  });

  it("is part of renaming the page, and is reported where it is not possible", async () => {
    const storage = new MemoryStorage({
      "pages/author.md": "- a\n",
      "pages/x.md": "- author:: Anna\n  id:: 1\n- [[author]]\n",
      "pages/y.md": "- author:: a\n  writer:: b\n",
    });
    const graph = new Graph(storage);
    await graph.refresh();
    const result = await graph.rename("author", "Writer");
    expect(result.kept).toBe("author:: is unchanged in pages/y.md, as the block already has writer::");
    expect(await storage.read("pages/x.md")).toBe("- writer:: Anna\n  id:: 1\n- [[Writer]]\n");
    expect(await storage.read("pages/y.md")).toBe("- author:: a\n  writer:: b\n");
  });

  it("changes nothing but keys, and no code, in thousands of random pages", () => {
    const pieces = ["author:: ", "Author:: v", "x", " ", "\n", "\n", "\n  ", "- ", "`", "```", "~~~", "> ", "\t", "#+BEGIN_SRC\n", "#+END_SRC\n", "| ", "id:: 1"];
    let seed = 1;
    const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    const failures: string[] = [];
    for (let run = 0; run < 20000 && failures.length < 5; run++) {
      const page = `- ${Array.from({ length: 1 + random(20) }, () => pieces[random(pieces.length)]).join("")}\n`;
      const { text } = renameProperty(page, "author", "zzzzzz");
      const was = page.split("\n");
      const now = text.split("\n");
      const onlyKeys = was.length === now.length && now.every((line, i) => line === was[i] || line === was[i].replace(/author(?=::)/i, "zzzzzz"));
      if (!onlyKeys) failures.push(JSON.stringify(page));
    }
    expect(failures).toEqual([]);
  }, 60_000);
});

it("says which files it could not read, until it can", async () => {
  class Unreadable extends MemoryStorage {
    broken = true;
    async read(path: string) {
      if (this.broken && path === "pages/x.md") throw new Error("unreadable");
      return super.read(path);
    }
  }
  const storage = new Unreadable({ "pages/x.md": "- word\n", "pages/y.md": "- a\n" });
  const graph = new Graph(storage);
  await graph.refresh();
  expect(graph.unreadable()).toEqual(["pages/x.md"]);
  expect(await graph.refresh()).toBe(false);
  storage.broken = false;
  expect(await graph.refresh()).toBe(true);
  expect(graph.unreadable()).toEqual([]);
  expect(graph.search("word").blocks).toHaveLength(1);
});

it("does not offer a page that only the block being typed refers to", async () => {
  const graph = new Graph(new MemoryStorage({ "pages/a.md": "- [[typed]]\n- [[other]] [[both]]\n- [[both]]\n" }));
  await graph.refresh();
  const titles = (index: number) => graph.matchingPages("", { title: "a", index }).map((p) => p.title).sort();
  expect(titles(0)).toEqual(["a", "both", "other"]);
  expect(titles(1)).toEqual(["a", "both", "typed"]);
  expect(graph.matchingPages("typed")).toHaveLength(1);
});

describe.each(Object.entries(fixtures))("a view of one block of %s", (_, text) => {
  const doc = parseDoc(text);
  const depth = depths(doc.blocks);
  const roots = doc.blocks.flatMap((block, i) => (block.bullet ? [i] : []));

  /** The file before and after the viewed block and its children. */
  function outside(root: number): [string, string] {
    const end = subtreeEnd(depth, root);
    return [doc.preamble + raws(doc).slice(0, root).join(""), raws(doc).slice(end).join("")];
  }

  function keeps(root: number, next: Doc) {
    const [head, tail] = outside(root);
    const out = serialize(next);
    expect(out.slice(0, head.length)).toBe(head);
    expect(out.slice(out.length - tail.length)).toBe(tail);
  }

  it.each(roots)("adding inside block %i stays inside", (root) => {
    const own = shownText(doc.blocks[root]);
    const results = [
      appendChild(doc, root, "new"),
      split(doc, root, body(doc.blocks[root]), 0, true).doc,
      split(doc, root, body(doc.blocks[root]), body(doc.blocks[root]).split("\n")[0].length, true).doc,
      paste(doc, root, fullText(doc.blocks[root], own), [{ text: "one", depth: 0 }, { text: "two", depth: 1 }], true)?.doc,
    ];
    for (const next of results) {
      if (!next) continue;
      // An open code fence swallows what follows, which `within` rejects.
      if (next.blocks.length > doc.blocks.length) {
        expect(within(doc, next, root)).toBe(true);
        keeps(root, next);
      }
    }
  });

  it.each(roots)("no operation let through for block %i changes anything else", (root) => {
    const end = subtreeEnd(depth, root);
    for (let i = root; i < end; i++) {
      const results = [
        indent(doc, i),
        outdent(doc, i),
        indentRange(doc, i, subtreeEnd(depth, i)),
        outdentRange(doc, i, subtreeEnd(depth, i)),
        moveRange(doc, i, i + 1, -1)?.doc,
        moveRange(doc, i, i + 1, 1)?.doc,
        removeRange(doc, i, subtreeEnd(depth, i)),
        join(doc, i, i + 1)?.doc,
        join(doc, i - 1, i)?.doc,
      ];
      for (const next of results) {
        if (next && next !== doc && within(doc, next, root)) keeps(root, next);
      }
    }
  });
});
