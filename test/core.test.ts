import { copyStamp } from "../src/core/issues";
import { diffLines, hunks } from "../src/core/diff";
import { autopair, deletePair } from "../src/core/editing";
import { extend, range, widen } from "../src/core/selection";
import { complete, completion } from "../src/core/editing";
import { assetPath, imageType, newAsset } from "../src/core/assets";
import { describe, expect, it } from "vitest";
import { Graph } from "../src/core/graph";
import { fileFromTitle, formatDay, parseDay, readConfig, titleFromFile } from "../src/core/names";
import { append, body, depths, join, fullText, shownText, indentRange, moveRange, outdentRange, outlineText, indent, outdent, parseDoc, serialize, setBody, split, appendChild, within, blockRef, findBlock, paste } from "../src/core/outline";
import { ConflictError, MemoryStorage } from "../src/core/storage";

const tricky = [
  "",
  "plain text without bullets",
  "title:: Hé 🎉\n\n- Met [[Anna]] é #garden\n  id:: 123\n\t- TODO child\n\t  ```js\n\t  - not a bullet\n\t  ```\n\n- ## Head\n-\n",
  "- crlf é\r\n\t- child\r\n\t  more\r\n",
  "\uFEFF- bom\n- two",
  "# Title\n\nparagraph\n\n- a\n  * nested star\n  | t |\n  |---|\n",
  "- a\n    - spaces\n\t\t- mixed   \n\n\n",
];

describe("outline", () => {
  it.each(tricky)("keeps %j byte for byte", (text) => {
    expect(serialize(parseDoc(text))).toBe(text);
  });

  it("splits into blocks, ignoring bullets inside code", () => {
    const doc = parseDoc(tricky[2]);
    expect(depths(doc.blocks)).toEqual([0, 1, 0, 0]);
    expect(body(doc.blocks[0])).toBe("Met [[Anna]] é #garden\nid:: 123");
    expect(body(doc.blocks[1])).toBe("TODO child\n```js\n- not a bullet\n```");
    expect(doc.blocks[0].refs).toEqual(["Anna", "garden"]);
  });

  it("changes only the edited block", () => {
    for (const text of tricky) {
      const doc = parseDoc(text);
      doc.blocks.forEach((block, i) => expect(serialize(setBody(doc, i, body(block)))).toBe(text));
    }
    expect(serialize(setBody(parseDoc(tricky[3]), 1, "changed\nmore"))).toBe("- crlf é\r\n\t- changed\r\n\t  more\r\n");
  });

  it("indents and outdents whole subtrees", () => {
    const doc = parseDoc("- a\n- b\n  second line\n\t- c\n");
    const indented = indent(doc, 1);
    expect(serialize(indented)).toBe("- a\n\t- b\n\t  second line\n\t\t- c\n");
    expect(serialize(outdent(indented, 1))).toBe(serialize(doc));
    expect(indent(doc, 0)).toBe(doc);
  });

  it("splits on enter, keeping properties with the original block", () => {
    const doc = parseDoc("- hello world\n  id:: 1\n");
    expect(serialize(split(doc, 0, "hello world\nid:: 1", 5).doc)).toBe("- hello\n  id:: 1\n-  world\n");
    expect(serialize(split(parseDoc("- a\n\t- b\n"), 0, "a", 1).doc)).toBe("- a\n\t-\n\t- b\n");
  });

  it("appends to files without a trailing newline", () => {
    expect(serialize(append(parseDoc("- a"), "b"))).toBe("- a\n- b\n");
    expect(serialize(append(parseDoc(""), ""))).toBe("-\n");
  });
});

describe("names", () => {
  const config = readConfig("{:file/name-format :triple-lowbar}");

  it("reads favorites from the config", () => {
    expect(readConfig(';; :favorites ["no"]\n{:favorites ["Anna" "a ]b"]}').favorites).toEqual(["Anna", "a ]b"]);
    expect(config.favorites).toEqual([]);
  });

  it("round-trips page titles through file names", () => {
    for (const title of ["a/b", "what?", "50%20 off", "x_/y", ".hidden", "Ærø"]) {
      expect(titleFromFile(fileFromTitle(title, config), config)).toBe(title);
    }
  });

  it("formats and parses journal titles", () => {
    expect(formatDay("2026-12-23", "MMM do, yyyy")).toBe("Dec 23rd, 2026");
    expect(parseDay("Dec 11th, 2026", "MMM do, yyyy")).toBe("2026-12-11");
    expect(parseDay("2026_01_05", "yyyy_MM_dd")).toBe("2026-01-05");
  });
});

describe("graph", () => {
  it("reads page properties above the first block or from a first block of only properties", async () => {
    const graph = new Graph(new MemoryStorage({
      "pages/a.md": "title:: Above\ntags:: people\n\n- x\n",
      "pages/b.md": "- title:: In block\n  tags:: people\n- y\n",
      "pages/c.md": "- some text\n  title:: Not a page title\n",
    }));
    await graph.refresh();
    expect(graph.page("Above").path).toBe("pages/a.md");
    expect(graph.page("In block").path).toBe("pages/b.md");
    expect(graph.page("c").path).toBe("pages/c.md");
    expect(graph.backlinks("people").map((l) => [l.page.title, l.blocks])).toEqual([
      ["Above", ["title:: Above\ntags:: people"]],
      ["In block", ["title:: In block\ntags:: people"]],
    ]);
  });

  it("indexes the same with a parser, and parses what it fails to return", async () => {
    const many = Object.fromEntries(
      Array.from({ length: 130 }, (_, i) => [`pages/p${i}.md`, `title:: Same ${i % 120}\n\n- [[Target]] ${i}\n`]),
    );
    const plain = new Graph(new MemoryStorage(many));
    await plain.refresh();
    let closed = 0;
    let batches = 0;
    const parsed = new Graph(new MemoryStorage(many), () => ({
      // Every other batch fails, and the rest finish in reverse order.
      parse: async (texts) => {
        const batch = batches++;
        await new Promise((resolve) => setTimeout(resolve, 20 - batch));
        return batch % 2 ? [] : texts.map(parseDoc);
      },
      close: () => void closed++,
    }));
    await parsed.refresh();
    expect(batches).toBeGreaterThan(1);
    expect(closed).toBe(1);
    expect(parsed.backlinks("Target")).toEqual(plain.backlinks("Target"));
    expect(parsed.page("Same 0")).toEqual(plain.page("Same 0"));
  });

  it("reads page icons from the preamble or the first block", async () => {
    const graph = new Graph(new MemoryStorage({
      "pages/Actions.md": "icon:: ➡️\n\n- a\n",
      "pages/Backlog.md": "- icon:: 📄\n- b\n",
      "pages/Plain.md": "- c\n  icon::\n",
    }));
    await graph.refresh();
    expect(graph.icon("actions")).toBe("➡️");
    expect(graph.icon("backlog")).toBe("📄");
    expect(graph.icon("plain")).toBeUndefined();
  });

  const files = {
    "journals/2026_12_29.md": "- Met [[anna]] #garden\n",
    "pages/Anna.md": "- hi [[Dec 29th, 2026]]\n",
  };

  it("indexes pages, backlinks and search", async () => {
    const graph = new Graph(new MemoryStorage(files));
    await graph.refresh();
    expect(graph.journals().map((p) => p.title)).toEqual(["Dec 29th, 2026"]);
    expect(graph.backlinks("Anna")).toHaveLength(1);
    expect(graph.backlinks("garden")[0].blocks).toEqual(["Met [[anna]] #garden"]);
    expect(graph.search("met").blocks).toHaveLength(1);
  });

  it("ranks pages, matching letters in order, and finds blocks by all words", async () => {
    const graph = new Graph(new MemoryStorage({
      "pages/opdragelse.md": "- a\n",
      "pages/Page.md": "title:: Page\n\n- soil for the raised bed\n- bed\n",
      "pages/Pages to read.md": "- b\n",
      "pages/My page.md": "- c\n",
      "pages/Garden.md": "- d\n",
    }));
    await graph.refresh();
    expect(graph.search("page").pages.map((p) => p.title)).toEqual(["Page", "Pages to read", "My page", "opdragelse"]);
    expect(graph.search("read pages").pages.map((p) => p.title)).toEqual(["Pages to read"]);
    expect(graph.search("BED soil").blocks.map((b) => [b.page.title, b.index])).toEqual([["Page", 0]]);
    expect(graph.search("title").blocks.map((b) => b.index)).toEqual([null]);
    expect(graph.search("  ")).toEqual({ pages: [], blocks: [] });
  });

  it("creates files for new pages and journals", async () => {
    const storage = new MemoryStorage(files);
    const graph = new Graph(storage);
    await graph.refresh();
    await graph.update("garden", (d) => append(d, "soil"));
    await graph.update("Dec 30th, 2026", (d) => append(d, "today"));
    expect(await storage.read("pages/garden.md")).toBe("- soil\n");
    expect(await storage.read("journals/2026_12_30.md")).toBe("- today\n");
  });

  it("does not overwrite a file changed elsewhere", async () => {
    const storage = new MemoryStorage(files);
    const graph = new Graph(storage);
    await graph.refresh();
    storage.put("pages/Anna.md", "- synced\n");
    await expect(graph.update("Anna", (d) => append(d, "mine"))).rejects.toThrow(ConflictError);
    expect(await storage.read("pages/Anna.md")).toBe("- synced\n");
    expect(serialize(graph.doc(graph.page("Anna")))).toBe("- synced\n");
  });
});

it("only files in assets are images of the graph", () => {
  expect(assetPath("../assets/a%20b.png")).toBe("assets/a b.png");
  expect(assetPath("assets/100%.png")).toBe("assets/100%.png");
  for (const url of ["../pages/a.md", "../assets/../a.png", "../assets/%2e%2e/a.png", "/home/a.png", "assets/"]) {
    expect(assetPath(url)).toBeNull();
  }
  expect(imageType("a.JPG")).toBe("image/jpeg");
  expect(imageType("a.pdf")).toBeUndefined();
});

it("new images are named as in Logseq, safely for a link", () => {
  expect(newAsset("My photo (1).JPG", "image/jpeg", 5)).toEqual({
    path: "assets/My_photo_1__5_0.jpg",
    link: "![My_photo_1_.jpg](../assets/My_photo_1__5_0.jpg)",
  });
  expect(newAsset("", "image/png", 5, 1).path).toBe("assets/image_5_1.png");
  expect(newAsset("..", "image/gif", 5).path).toBe("assets/image_5_0.gif");
});

it("never writes over an attachment", async () => {
  const storage = new MemoryStorage({ "assets/a.svg": "one" });
  await expect(storage.writeAsset("assets/a.svg", new Uint8Array())).rejects.toThrow();
  await storage.writeAsset("assets/b.png", new Uint8Array([1]));
  await expect(storage.writeAsset("assets/b.png", new Uint8Array())).rejects.toThrow();
  expect(await storage.list()).toEqual([]);
});

it("completes the link or tag being typed", () => {
  const typed = (text: string, title: string) => {
    const at = text.indexOf("|");
    const draft = text.replace("|", "");
    const found = completion(draft, at);
    return found && complete(draft, at, found, title).text;
  };
  expect(typed("a [[An| b", "Anna")).toBe("a [[Anna]] b");
  expect(typed("[[An|]] b", "Anna")).toBe("[[Anna]] b");
  expect(typed("#[[ra|", "raised beds")).toBe("#[[raised beds]]");
  expect(typed("a #gar|", "garden")).toBe("a #garden");
  expect(typed("#ra|", "raised beds")).toBe("#[[raised beds]]");
  for (const text of ["# |", "## T|", "a#b|", "[[a]] b|", "`[[a|", "```\n[[a|"]) expect(typed(text, "x")).toBeNull();
});

it("selects blocks with their children, and climbs to the parents as Logseq does", () => {
  const { blocks } = parseDoc("- a\n\t- b\n\t\t- c\n\t- d\n- e\n");
  const hidden = blocks.map(() => false);
  expect(range(blocks, { anchor: 1, head: 1 })).toEqual([1, 3]);
  expect(widen(blocks, { anchor: 2, head: 2 })).toEqual({ anchor: 1, head: 1 });
  expect(widen(blocks, { anchor: 1, head: 1 })).toEqual({ anchor: 0, head: 0 });
  expect(widen(blocks, { anchor: 0, head: 0 })).toEqual({ anchor: 0, head: 4 });
  const down = extend(blocks, hidden, { anchor: 1, head: 1 }, 1);
  expect(range(blocks, down)).toEqual([1, 4]);
  expect(range(blocks, extend(blocks, hidden, down, -1))).toEqual([1, 3]);
  expect(range(blocks, extend(blocks, hidden, { anchor: 3, head: 3 }, -1))).toEqual([2, 4]);
});

it("copies blocks as an outline without their ids", () => {
  const doc = parseDoc("- a\n\t- b\n\t  id:: 1\n\t  more\n\t\t- c\n\t- d\n");
  expect(outlineText(doc, 1, 3)).toBe("- b\n  more\n\t- c");
});

it("indents and outdents several blocks as one", () => {
  const text = "- a\n- b\n\t- c\n- d\n- e\n";
  const indented = indentRange(parseDoc(text), 1, 4);
  expect(serialize(indented)).toBe("- a\n\t- b\n\t\t- c\n\t- d\n- e\n");
  expect(serialize(outdentRange(indented, 1, 4))).toBe(text);
  for (const [from, end] of [[0, 2], [2, 3]]) expect(serialize(indentRange(parseDoc(text), from, end))).toBe(text);
  expect(serialize(outdentRange(indented, 0, 2))).toBe(serialize(indented));
  expect(serialize(indentRange(parseDoc("- a\n  collapsed:: true\n\t- x\n- b\n"), 2, 3))).toBe("- a\n\t- x\n\t- b\n");
});

it("moves blocks among their siblings and into neighbouring parents, as Logseq does", () => {
  const text = "- a\n\t- b\n- c\n\t- d\n\t- e\n- f";
  const moved = (from: number, end: number, by: -1 | 1, source = text) => {
    const result = moveRange(parseDoc(source), from, end, by);
    return result && serialize(result.doc);
  };
  expect(moved(2, 5, -1)).toBe("- c\n\t- d\n\t- e\n- a\n\t- b\n- f");
  expect(moved(2, 5, 1)).toBe("- a\n\t- b\n- f\n- c\n\t- d\n\t- e");
  expect(moved(3, 5, -1)).toBe("- a\n\t- b\n\t- d\n\t- e\n- c\n- f");
  expect(moved(3, 5, 1)).toBe("- a\n\t- b\n- c\n- f\n\t- d\n\t- e");
  expect(moved(0, 1, -1)).toBeNull();
  expect(moved(1, 2, -1)).toBeNull();
  expect(moved(5, 6, 1)).toBeNull();
  expect(moved(1, 3, 1)).toBeNull();
  expect(moved(3, 4, -1, "- a\n  collapsed:: true\n\t- x\n- p\n\t- q\n")).toBe("- a\n\t- x\n\t- q\n- p\n");
});

it("keeps id and collapsed out of the editor, but not out of the file", () => {
  const [block] = parseDoc("- TODO a\n  id:: 1\n  collapsed:: true\n  more\n  key:: v\n").blocks;
  expect(shownText(block)).toBe("TODO a\nmore\nkey:: v");
  expect(fullText(block, "TODO b\nmore")).toBe("TODO b\nid:: 1\ncollapsed:: true\nmore");
  expect(fullText(block, "TODO a\nid:: 2")).toBe("TODO a\ncollapsed:: true\nid:: 2");
  expect(fullText(block, "TODO ```js\nx")).toBe("TODO ```js\nx\nid:: 1\ncollapsed:: true");
  const [code] = parseDoc("- ```\n  id:: not one\n  ```\n").blocks;
  expect(shownText(code)).toBe("```\nid:: not one\n```");
});

it("joins blocks, keeping properties and dates below the text", () => {
  const joined = (text: string, i = 0, j = 1) => {
    const result = join(parseDoc(text), i, j);
    return result && [serialize(result.doc), result.cursor];
  };
  expect(joined("- a\n- b\n")).toEqual(["- ab\n", 1]);
  expect(joined("- a\n  id:: 1\n- TODO b\n  SCHEDULED: <2027-01-02 Sat>\n")).toEqual([
    "- aTODO b\n  id:: 1\n  SCHEDULED: <2027-01-02 Sat>\n",
    1,
  ]);
  expect(joined("- a\n- \n  id:: 2\n")).toEqual(["- a\n  id:: 2\n", 1]);
  expect(joined("- a\n  id:: 1\n- b\n  id:: 2\n")).toBeNull();
  expect(joined("- a\n- ![i](../assets/i.png)\n")).toEqual(["- a ![i](../assets/i.png)\n", 1]);
  // The children go to a sibling that has none, collapsed or not.
  expect(joined("- a\n- b\n  collapsed:: true\n\t- c\n")).toEqual(["- ab\n  collapsed:: true\n\t- c\n", 1]);
  expect(joined("- a\n\t- b\n\t\t- c\n")).toBeNull();
  expect(joined("- ```\n  x\n  ```\n- b\n")).toEqual(["- ```\n  x\n  ```\n  b\n", 10]);
});

it("pairs brackets and formatting characters as Logseq does", () => {
  /** `|` is the cursor, or both ends of a selection. */
  const type = (before: string, char: string, suggesting = false) => {
    const start = before.indexOf("|");
    const last = before.lastIndexOf("|");
    const end = last > start ? last - 1 : start;
    const next = autopair({ text: before.replaceAll("|", ""), start, end }, char, suggesting);
    return next && `${next.text.slice(0, next.start)}|${next.text.slice(next.start)}`;
  };
  expect(type("|", "[")).toBe("[|]");
  expect(type("[|]", "[")).toBe("[[|]]");
  expect(type("[[a|]]", "]")).toBe("[[a]|]");
  expect(type("see |", "(")).toBe("see (|)");
  expect(type("f|", "(")).toBeNull();
  expect(type("|", "`")).toBe("`|`");
  expect(type("`a|`", "`")).toBe("`a`|");
  expect(type("``|``", "`")).toBe("```|```");
  expect(type("|", "*")).toBeNull();
  expect(type("a |word| b", "*")).toBe("a *word|* b");
  expect(type("*word|*", "*")).toBe("*word*|");
  expect(type("|word|", "[")).toBe("[word|]");
  expect(type("$|", "$")).toBe("$$|$$");
  expect(type("^|", "^")).toBe("^^|^^");
  expect(type("|", '"')).toBeNull();
  // Closing a code block by hand.
  expect(type("```\nx\n|", "`")).toBeNull();
  expect(type("~~~\nx\n~~|", "~")).toBeNull();
  expect(type("```\n|```", "`")).toBe("```\n`|``");
  expect(type("[[a |]]", "(", true)).toBeNull();
  expect(deletePair({ text: "a ()", start: 3, end: 3 })).toEqual({ text: "a ", start: 2, end: 2 });
  expect(deletePair({ text: "a (x)", start: 4, end: 4 })).toBeNull();
});

describe("issues in a graph", () => {
  const issues = async (files: Record<string, string>) => {
    const graph = new Graph(new MemoryStorage(files));
    await graph.refresh();
    return graph.issues((await graph.listAssets()).map((a) => a.path)).map(({ kind, path, line, page }) => [kind, path, line, page?.title ?? null]);
  };

  it("finds files that share a name, of which one is hidden", async () => {
    expect(await issues({ "pages/Note.md": "- a\n", "pages/other.md": "title:: note\n- b\n" })).toEqual([
      ["name", "pages/Note.md", undefined, null],
      ["name", "pages/other.md", undefined, "note"],
    ]);
  });

  it("finds sync conflict copies, without repeating what they share", async () => {
    const text = "- a\n  id:: 1\n";
    for (const copy of ["a.sync-conflict-20270101-120000-ABCDEFG", "a (conflicted copy 2027-01-01)", "a_conflict-20270101-120000"]) {
      const found = await issues({ "pages/a.md": text, [`pages/${copy}.md`]: text });
      expect(found.map(([kind, path]) => [kind, path])).toEqual([["conflict", `pages/${copy}.md`]]);
    }
  });

  it("names the file a conflict copy is of", async () => {
    for (const copy of [
      "a.sync-conflict-20270101-120000-ABCDEFG",
      "a (Anna's conflicted copy 2027-01-01)",
      "a (conflicted copy 2027-01-01 120000)",
      "a_conflict-20270101-120000",
    ]) {
      const graph = new Graph(new MemoryStorage({ "pages/a.md": "- a\n", [`pages/${copy}.md`]: "- b\n" }));
      await graph.refresh();
      expect(graph.issues().map((issue) => [issue.original, issue.page?.title])).toEqual([["pages/a.md", "a"]]);
    }
  });

  it("reads the date and device from the name of a copy", () => {
    expect(copyStamp("pages/a.sync-conflict-20261230-181500-K3J9QWE.md")).toEqual({ date: "2026-12-30 18:15", device: "K3J9QWE" });
    expect(copyStamp("pages/a (conflicted copy 2027-01-01).md")).toEqual({ date: "2027-01-01", device: null });
    expect(copyStamp("pages/a.sync-conflict-1.md")).toBeNull();
  });

  it("finds repeated ids by line, but not those in code", async () => {
    expect(
      await issues({
        "pages/a.md": "title:: a\n\n- one\n  more\n- two\n  id:: 1\n",
        "journals/2027_01_01.md": "- x\r\n\t- y\r\n\t  id:: 1\r\n- ```\r\n  id:: 2\r\n  ```\r\n",
        "pages/b.md": "- ```\n  id:: 2\n  ```\n- id:: \n- id:: \n",
      }),
    ).toEqual([
      ["id", "journals/2027_01_01.md", 3, "Jan 1st, 2027"],
      ["id", "pages/a.md", 6, "a"],
    ]);
  });

  it("keeps the original as the page when a copy has its name", async () => {
    for (const files of [["pages/a.md", "pages/a.sync-conflict-1.md"], ["pages/b.sync-conflict-1.md", "pages/b.md"]]) {
      const graph = new Graph(new MemoryStorage(Object.fromEntries(files.map((path) => [path, "title:: A\n- x\n"]))));
      await graph.refresh();
      expect(graph.page("A").path).not.toContain("conflict");
    }
  });

  it("finds assets nothing refers to, but not the highlights of a PDF", async () => {
    expect(
      await issues({
        "pages/a.md": "- ![x](../assets/my%20used.png) [p](../assets/book.pdf)\n",
        "assets/my used.png": "",
        "assets/book.pdf": "",
        "assets/book.edn": "",
        "assets/old.png": "",
      }),
    ).toEqual([["asset", "assets/old.png", undefined, null]]);
  });

  const samples = import.meta.glob("../sample-graphs/*/**/*.{md,edn,svg}", { query: "?raw", import: "default", eager: true });
  const sample = (graph: string) => {
    const prefix = `../sample-graphs/${graph}/`;
    const files = Object.entries(samples).filter(([path]) => path.startsWith(prefix));
    expect(files.length).toBeGreaterThan(0);
    return issues(Object.fromEntries(files.map(([path, text]) => [path.slice(prefix.length), text as string])));
  };

  it("finds none in the showcase graph", async () => {
    expect(await sample("showcase")).toEqual([]);
  });

  it("finds the deliberate ones in the features graph", async () => {
    expect((await sample("features")).map(([kind, path]) => [kind, path])).toEqual([
      ["conflict", "pages/projects___garden.sync-conflict-20261230-181500-K3J9QWE.md"],
      ["conflict", "pages/projects___garden.sync-conflict-20261231-090000-M7P2XYZ.md"],
      ["name", "pages/Seed list.md"],
      ["name", "pages/Seeds.md"],
      ["id", "pages/Seeds.md"],
      ["id", "pages/Seeds.md"],
      ["asset", "assets/old-plan.svg"],
    ]);
  });
});

describe("a view of one block", () => {
  const doc = parseDoc("- a\n- b\n  - c\n  - d\n- e\n");

  it("adds children where Enter and paste would add siblings", () => {
    const leaf = parseDoc("- a\n- b\n- e\n");
    expect(serialize(split(leaf, 1, "b", 1, true).doc)).toBe("- a\n- b\n\t-\n- e\n");
    expect(serialize(split(leaf, 1, "b", 0, true).doc)).toBe("- a\n- b\n\t-\n- e\n");
    expect(serialize(paste(leaf, 1, "", [{ text: "x", depth: 0 }], true)!.doc)).toBe("- a\n-\n\t- x\n- e\n");
    expect(serialize(appendChild(doc, 1, "x"))).toBe("- a\n- b\n  - c\n  - d\n  - x\n- e\n");
  });

  it("puts Enter on a collapsed block inside it", () => {
    const closed = parseDoc("- a\n  collapsed:: true\n  - b\n");
    expect(serialize(split(closed, 0, body(closed.blocks[0]), 1, true).doc)).toBe("- a\n  collapsed:: true\n  -\n  - b\n");
  });

  it("refuses what would leave it", () => {
    expect(within(doc, outdent(doc, 2), 1)).toBe(false);
    expect(within(doc, indent(doc, 1), 1)).toBe(false);
    expect(within(doc, moveRange(doc, 1, 2, -1)!.doc, 1)).toBe(false);
    expect(within(doc, moveRange(doc, 3, 4, 1)!.doc, 1)).toBe(false);
    expect(within(doc, join(doc, 0, 1)?.doc ?? parseDoc(""), 1)).toBe(false);
    expect(within(doc, indent(doc, 3), 1)).toBe(true);
    expect(within(doc, moveRange(doc, 2, 3, 1)!.doc, 1)).toBe(true);
  });

  it("finds its block again after the page has changed", () => {
    const ref = blockRef(doc, 2);
    expect(findBlock(parseDoc("- new\n" + serialize(doc)), ref)).toBe(3);
    expect(findBlock(parseDoc("- a\n- b\n  - d\n- c\n"), ref)).toBe(null);
  });
});

describe("a diff of two files", () => {
  const marked = (a: string, b: string) => diffLines(a, b).map((line) => line.mark + line.text);

  it("marks the lines of only one of them", () => {
    expect(marked("a\nb\nc\n", "a\nx\nc\nd\n")).toEqual([" a", "-b", "+x", " c", "+d"]);
  });

  it("ignores line endings", () => {
    expect(marked("a\r\nb\r\n", "a\nb")).toEqual([" a", " b"]);
  });

  it("leaves out what is far from a change", () => {
    const found = hunks(diffLines("1\n2\n3\n4\n5\n", "1\n2\nx\n4\n5\n"), 1);
    expect(found.map((line) => line && line.mark + line.text)).toEqual([null, " 2", "-3", "+x", " 4", null]);
  });
});
