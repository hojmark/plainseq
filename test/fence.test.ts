import { describe, expect, it } from "vitest";
import { indentCode, inFence } from "../src/core/fence";
import { splice } from "../src/core/tasks";

/** `|` marks the selection. */
function tab(marked: string, back = false) {
  const from = marked.indexOf("|");
  const last = marked.lastIndexOf("|");
  const text = marked.replaceAll("|", "");
  const splices = indentCode(text, from, last > from ? last - 1 : from, back);
  return splices && splice(text, splices);
}

describe("inFence", () => {
  it.each(["```", "```js\nx", "~~~\nx", "> ```\n> x", "  ```\nx"])("is inside %j", (text) =>
    expect(inFence(text)).toBe(true),
  );
  it.each(["", "a ``` b", "```\nx\n```", "~~~\nx\n~~~"])("is outside %j", (text) => expect(inFence(text)).toBe(false));
});

describe("indentCode", () => {
  it("inserts at the cursor", () => expect(tab("```\na|b\n```")).toBe("```\na  b\n```"));
  it("indents the selected lines", () => expect(tab("```\n|a\n\nb|\nc\n```")).toBe("```\n  a\n\n  b\nc\n```"));
  it("stops at the closing fence", () => expect(tab("```\n|a\n```\nb|")).toBe("```\n  a\n```\nb"));
  it("outdents one step", () => expect(tab("```\n    a|\n```", true)).toBe("```\n  a\n```"));
  it("leaves unindented code alone", () => expect(tab("```\na|\n```", true)).toBe("```\na\n```"));
  it.each(["|a", "|```\na\n```", "```|\na\n```", "```\na\n|```", "\n|a"])("is not for %j", (text) =>
    expect(tab(text)).toBeNull(),
  );
});
