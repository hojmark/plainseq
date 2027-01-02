import { describe, expect, it } from "vitest";
import * as editor from "../src/core/editing";
import { readConfig } from "../src/core/names";
import { label, matches, sequenceReader } from "../src/ui/shortcuts";

const key = (key: string, held: Partial<Record<"ctrlKey" | "altKey" | "shiftKey", boolean>> = {}) => ({
  key, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...held,
});

/** `|` marks the cursor, or the ends of the selection. */
const selection = (marked: string) => {
  const start = marked.indexOf("|");
  const last = marked.lastIndexOf("|");
  return { text: marked.replaceAll("|", ""), start, end: last > start ? last - 1 : start };
};
const shown = ({ text, start, end }: editor.Selection) =>
  text.slice(0, start) + "|" + (end > start ? text.slice(start, end) + "|" : "") + text.slice(end);
const run = (command: (s: editor.Selection) => editor.Selection, marked: string) => shown(command(selection(marked)));

describe("shortcuts", () => {
  it("reads overrides from the config", () => {
    const { shortcuts } = readConfig(`{
      ;; :shortcuts {:editor/bold "x"}
      :shortcuts
      {:editor/bold "ctrl+shift+b"
       :editor/highlight false
       :editor/up ["ctrl+k" "up"]}}`);
    expect(shortcuts).toEqual({
      "editor/bold": ["ctrl+shift+b"],
      "editor/highlight": [],
      "editor/up": ["ctrl+k", "up"],
    });
    expect(matches(key("B", { ctrlKey: true, shiftKey: true }), "editor/bold", shortcuts)).toBe(true);
    expect(matches(key("b", { ctrlKey: true }), "editor/bold", shortcuts)).toBe(false);
    expect(matches(key("H", { ctrlKey: true, shiftKey: true }), "editor/highlight", shortcuts)).toBe(false);
    expect(label("editor/bold", shortcuts)).toBe("Ctrl+Shift+B");
    expect(label("editor/highlight", shortcuts)).toBe("");
  });

  it("reads sequences, only with modifiers while typing", () => {
    const read = sequenceReader();
    const ids = ["go/all-graphs", "search/re-index"] as const;
    expect(read(key("g"), [...ids], {}, false, 0)).toBe(null);
    expect(read(key("Shift", { shiftKey: true }), [...ids], {}, false, 10)).toBe(null);
    expect(read(key("G", { shiftKey: true }), [...ids], {}, false, 20)).toBe("go/all-graphs");
    read(key("g"), [...ids], {}, true, 30);
    expect(read(key("G", { shiftKey: true }), [...ids], {}, true, 40)).toBe(null);
    read(key("c", { ctrlKey: true }), [...ids], {}, true, 50);
    expect(read(key("s", { ctrlKey: true }), [...ids], {}, true, 60)).toBe("search/re-index");
    read(key("g"), [...ids], {}, false, 100);
    expect(read(key("G", { shiftKey: true }), [...ids], {}, false, 2000)).toBe(null);
  });
});

describe("editing commands", () => {
  const bold = (s: editor.Selection) => editor.toggleFormat(s, "**");

  it("formats and unformats", () => {
    expect(run(bold, "a |word |b")).toBe("a **word|** b");
    expect(run(bold, "a **|word|** b")).toBe("a |word| b");
    expect(run(bold, "a | b")).toBe("a **|** b");
  });

  it("inserts links", () => {
    expect(run(editor.insertLink, "|")).toBe("[|]()");
    expect(run(editor.insertLink, "|text|")).toBe("[text](|)");
    expect(run(editor.insertLink, "|https://a.b|")).toBe("[|](https://a.b)");
  });

  it("links pasted addresses and selected text", () => {
    const pasted = (marked: string, text: string) => run((s) => editor.pasteLink(s, text) ?? s, marked);
    expect(pasted("see |this| now", "https://a.b")).toBe("see [this](https://a.b)| now");
    expect(pasted("|this |now", "https://a.b")).toBe("[this](https://a.b) |now");
    expect(pasted("|https://a.b|", "this")).toBe("[this](https://a.b)|");
    for (const marked of ["|https://a.b|", "[x](|old|)", "[|old|](https://a.b)", "|a\nb|", "a|"]) {
      expect(editor.pasteLink({ text: marked.replace(/\|/g, ""), start: marked.indexOf("|"), end: marked.lastIndexOf("|") - (marked.indexOf("|") < marked.lastIndexOf("|") ? 1 : 0) }, "https://c.d")).toBeNull();
    }
  });

  it("deletes and moves", () => {
    expect(run(editor.killLineBefore, "one\ntwo |three")).toBe("one\n|three");
    expect(run(editor.killLineAfter, "one |two\nthree")).toBe("one |\nthree");
    expect(run(editor.forwardWord, "|one two")).toBe("one| two");
    expect(run(editor.backwardWord, "one two|")).toBe("one| two");
    expect(run(editor.forwardKillWord, "|one two")).toBe("|two");
    expect(run(editor.backwardKillWord, "one two|")).toBe("one|");
    expect(run(editor.clearBlock, "text|\nid:: 1")).toBe("|\nid:: 1");
  });

  it("moves between lines", () => {
    expect(editor.lineMove("abc\nde", 2, 1)).toBe(6);
    expect(editor.lineMove("abc\nde", 6, -1)).toBe(2);
    expect(editor.lineMove("\nde", 2, -1)).toBe(0);
    expect(editor.lineMove("abc", 1, -1)).toBe(null);
    expect(editor.lineMove("abc", 1, 1)).toBe(null);
  });

  it("finds the link nearest the cursor", () => {
    const text = "see [[A page]] and #tag, or [x](https://a.b) [y]([[B]])";
    expect(editor.linkAt(text, 6)).toEqual({ page: "A page" });
    expect(editor.linkAt(text, 20)).toEqual({ page: "tag" });
    expect(editor.linkAt(text, 29)).toEqual({ url: "https://a.b" });
    expect(editor.linkAt(text, 47)).toEqual({ page: "B" });
    expect(editor.linkAt("nothing", 0)).toBe(null);
  });
});
