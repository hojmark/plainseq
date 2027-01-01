import { describe, expect, it } from "vitest";
import { ednGet, ednSet } from "../src/core/edn";
import { Graph } from "../src/core/graph";
import { readConfig } from "../src/core/names";
import { append, body, changeTask, depths, indent, outdent, parseDoc, paste, pastedBlocks, remove, removeLink, serialize, setBody, split, hasChildren, isCollapsed, setAllCollapsed, setCollapsed, type Doc, outlineText, removeRange, subtreeEnd, join, setDraft, shownText, fullText, indentRange, outdentRange, moveRange } from "../src/core/outline";
import { MemoryStorage } from "../src/core/storage";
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
