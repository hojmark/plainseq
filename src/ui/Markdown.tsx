import { isTauri } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";
import { Fragment, useMemo, type ReactNode } from "react";
import { parse, tagName, type Item, type Node } from "../core/parse";

type Open = (title: string) => void;

const hidden = new Set(["id", "collapsed"]);

function PageLink({ title, label, open, bracketed }: { title: string; label: ReactNode; open: Open; bracketed?: boolean }) {
  return (
    <a
      className={bracketed ? "page-link page-ref" : "page-link"}
      href="#"
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        open(title);
      }}
    >
      {label}
    </a>
  );
}

function inline(nodes: any[], open: Open): ReactNode[] {
  return nodes.map(([type, value]: Node, i) => {
    switch (type) {
      case "Plain":
        return value;
      case "Break_Line":
      case "Hard_Break_Line":
        return <br key={i} />;
      case "Code":
      case "Verbatim":
        return <code key={i}>{value}</code>;
      case "Emphasis": {
        const [[kind], children] = value;
        const Tag = ({ Bold: "strong", Italic: "em", Strike_through: "del", Highlight: "mark" } as const)[
          kind as "Bold"
        ] ?? "span";
        return <Tag key={i}>{inline(children, open)}</Tag>;
      }
      case "Tag": {
        const title = tagName(value);
        return <PageLink key={i} title={title} label={`#${title}`} open={open} />;
      }
      case "Nested_link":
        return <PageLink key={i} title={value.content.slice(2, -2)} label={value.content} open={open} />;
      case "Link": {
        const [kind, target] = value.url;
        const label = value.label.length && value.label.some((n: Node) => n[1]) ? inline(value.label, open) : null;
        if (kind === "Page_ref") return <PageLink key={i} title={target} label={label ?? target} open={open} bracketed={!label} />;
        if (kind === "Complex" && /^(https?|mailto)$/.test(target.protocol) && !value.full_text.startsWith("!")) {
          const href = /^[a-z]+:/i.exec(value.full_text)
            ? value.full_text
            : `${target.protocol}:${target.protocol === "mailto" ? "" : "//"}${target.link.replace(/^\/\//, "")}`;
          return (
            <a
              key={i}
              href={href}
              target="_blank"
              rel="noreferrer"
              onClick={(e) => {
                e.stopPropagation();
                if (isTauri()) {
                  e.preventDefault();
                  void openUrl(href);
                }
              }}
            >
              {label ?? href}
            </a>
          );
        }
        return value.full_text;
      }
      default:
        return typeof value === "string" ? value : null;
    }
  });
}

/** The parts of a quote have no source positions, so any unknown part makes the whole quote plain text. */
const quotable = (nodes: Node[]): boolean =>
  nodes.every(([type, value]) => type === "Paragraph" || type === "Src" || (type === "Quote" && quotable(value)));

function quote(nodes: Node[], open: Open): ReactNode {
  return (
    <blockquote>
      {nodes.map(([type, value], i) => {
        if (type === "Src") {
          return (
            <pre key={i}>
              <code>{value.lines.join("").trimEnd()}</code>
            </pre>
          );
        }
        if (type === "Quote") return <Fragment key={i}>{quote(value, open)}</Fragment>;
        const end = value.findLastIndex((n: Node) => n[0] !== "Break_Line");
        return <p key={i}>{inline(value.slice(0, end + 1), open)}</p>;
      })}
    </blockquote>
  );
}

function blocks(items: Item[], source: Uint8Array, open: Open): ReactNode[] {
  return items.map(([[type, value], { start_pos, end_pos }], i) => {
    const raw = () => new TextDecoder().decode(source.subarray(start_pos, end_pos));
    switch (type) {
      case "Paragraph":
        if (value.every((n: Node) => n[0] === "Break_Line")) return null;
        return <p key={i}>{inline(value, open)}</p>;
      case "Heading": {
        const Tag = value.size ? (`h${Math.min(value.size, 6)}` as "h1") : "p";
        return (
          <Tag key={i}>
            {value.marker && <span className="marker">{value.marker} </span>}
            {value.priority && `[#${value.priority}] `}
            {inline(value.title, open)}
          </Tag>
        );
      }
      case "Property_Drawer": {
        const shown = value.filter(([name]: [string]) => !hidden.has(name));
        return shown.map(([name, text]: [string, string]) => (
          <div key={`${i}-${name}`} className="property">
            <span>{name}:</span> {text}
          </div>
        ));
      }
      case "Quote":
        if (quotable(value)) return <Fragment key={i}>{quote(value, open)}</Fragment>;
        return (
          <pre key={i} className="unsupported">
            {raw().trimEnd()}
          </pre>
        );
      case "Src":
        return (
          <pre key={i}>
            <code>{raw().replace(/^\s*```.*\r?\n|\r?\n\s*```\s*$/g, "")}</code>
          </pre>
        );
      default:
        return (
          <pre key={i} className="unsupported">
            {raw().trimEnd()}
          </pre>
        );
    }
  });
}

export function Markdown({ text, open }: { text: string; open: Open }) {
  const items = useMemo(() => parse(text), [text]);
  return <>{blocks(items, new TextEncoder().encode(text), open)}</>;
}
