import mldoc from "mldoc";

export type Node = [string, any?, any?];
export type Item = [Node, { start_pos: number; end_pos: number }];

const config = JSON.stringify({
  toc: false,
  parse_outline_only: false,
  heading_number: false,
  keep_line_break: true,
  format: "Markdown",
  heading_to_list: false,
  exporting_keep_properties: false,
  export_md_remove_options: [],
});

/** Positions in the result are UTF-8 byte offsets. */
export function parse(text: string): Item[] {
  return JSON.parse(mldoc.Mldoc.parseJson(text, config));
}

// Follows get-tag in Logseq OG (github.com/logseq/og, AGPL-3.0):
// deps/graph-parser/src/logseq/graph_parser/block.cljs. Modified in 2026.
const plainText = (nodes: any[]): string =>
  nodes
    .map(([type, value]) => {
      if (type === "Plain") return value;
      if (type === "Link") return value.url[0] === "Page_ref" ? value.url[1] : value.full_text;
      if (type === "Nested_link") return value.content;
      return "";
    })
    .join("");

export const tagName = (children: any[]): string => plainText(children);

/** Names of all pages referenced by links and tags anywhere inside an AST. */
export function refs(ast: unknown, out: string[] = []): string[] {
  if (Array.isArray(ast)) {
    const [type, value] = ast;
    if (type === "Tag") out.push(tagName(value));
    else if (type === "Link" && value?.url?.[0] === "Page_ref") out.push(value.url[1]);
    else if (type === "Nested_link") out.push(value.content.slice(2, -2));
    else {
      if (type === "Property_Drawer") {
        for (const [key, text] of value) {
          if (key === "tags") {
            out.push(...String(text).split(",").map((t) => t.trim().replace(/^#?(\[\[(.*)\]\])?/, "$2")).filter(Boolean));
          }
        }
      }
      for (const child of ast) refs(child, out);
    }
  } else if (ast && typeof ast === "object") {
    for (const child of Object.values(ast)) refs(child, out);
  }
  return out;
}
